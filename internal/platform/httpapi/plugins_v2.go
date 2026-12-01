package httpapi

import (
	"context"
	"errors"
	"fmt"
	pluginv2 "media-tool/internal/modules/plugins/v2"
	"media-tool/internal/platform/secrets"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/dingding229/mediatool-plugin/sdk/contracts"
)

type PluginInstances interface {
	List(context.Context, int, int) ([]pluginv2.Instance, error)
	Apply(context.Context, string, pluginv2.Request) (pluginv2.Instance, error)
}

func (a *API) pluginInstances() (PluginInstances, error) {
	if a.Deps.PluginInstances != nil {
		return a.Deps.PluginInstances, nil
	}
	if a.Deps.DB == nil {
		return nil, pluginv2.ErrUnavailable
	}
	vault, e := secrets.New(a.Config.SecretKey)
	if e != nil {
		return nil, pluginv2.ErrUnavailable
	}
	root := a.Config.PluginDataRoot
	if root == "" {
		root = "/data/plugins"
	}
	if !filepath.IsAbs(root) {
		return nil, pluginv2.ErrUnavailable
	}
	return pluginv2.Store{DB: a.Deps.DB, Vault: vault, Root: root}, nil
}

// No request bodies, keys, configuration or raw errors enter failure records.
func pluginOperationCode(e error) string {
	var rpc *contracts.Error
	switch {
	case errors.As(e, &rpc) && rpc.Code == contracts.PermissionDenied:
		return "plugin_permission_denied"
	case errors.As(e, &rpc) && rpc.Code == contracts.Busy:
		return "plugin_busy"
	case errors.Is(e, pluginv2.ErrInvalid):
		return "invalid_plugin_request"
	case errors.Is(e, pluginv2.ErrConflict):
		return "plugin_conflict"
	case errors.Is(e, pluginv2.ErrNotFound):
		return "plugin_not_found"
	default:
		return "plugins_unavailable"
	}
}
func (a *API) pluginOperationRejected(w http.ResponseWriter, r *http.Request, code string) {
	if a.Deps.Logger != nil {
		a.Deps.Logger.InfoContext(r.Context(), "Plugin operation rejected", "module", "plugins", "resultCode", code, "requestId", w.Header().Get("X-Request-ID"))
	}
}
func pluginV2Error(w http.ResponseWriter, e error) {
	var expired *pluginv2.ReplayExpired
	if errors.As(e, &expired) {
		w.Header().Set("X-Event-Retired-Cursor", fmt.Sprint(expired.RetiredCursor))
		fail(w, 410, "event_retention_expired", "事件已超出7天保留窗口，请核对游标后选择仍可用的历史；不会自动重放")
		return
	}
	var rpc *contracts.Error
	if errors.As(e, &rpc) && rpc.Code == contracts.PermissionDenied {
		message := contracts.SafeError(rpc).Message
		if message == "permission_denied" {
			message = "插件扩展缺少已确认的权限，请在插件页核对并确认权限后重试"
		}
		fail(w, 403, "plugin_permission_denied", message)
		return
	}
	if errors.As(e, &rpc) && rpc.Code == contracts.Busy {
		w.Header().Set("Retry-After", "1")
		fail(w, 429, "plugin_busy", "插件执行队列繁忙")
		return
	}

	switch {
	case errors.Is(e, pluginv2.ErrInvalid):
		fail(w, 400, "invalid_plugin_request", "插件参数或权限确认无效")
	case errors.Is(e, pluginv2.ErrConflict):
		fail(w, 409, "plugin_conflict", "插件定义或修订已变化，请刷新并重新确认")
	case errors.Is(e, pluginv2.ErrNotFound):
		fail(w, 404, "plugin_not_found", "当前内置库中未找到插件或实例")
	default:
		fail(w, 503, "plugins_unavailable", "插件服务暂不可用")
	}
}
func (a *API) pluginV2Catalog(w http.ResponseWriter, r *http.Request) {
	start, limit, e := pluginPage(r)
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	out, e := pluginv2.Catalog()
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	if q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q"))); q != "" {
		filtered := make([]pluginv2.Definition, 0, len(out))
		for _, d := range out {
			if strings.Contains(strings.ToLower(d.Manifest.ID), q) ||
				strings.Contains(strings.ToLower(d.Manifest.Name), q) ||
				strings.Contains(strings.ToLower(d.Manifest.Description), q) {
				filtered = append(filtered, d)
			}
		}
		out = filtered
	}
	total := len(out)
	if start > total {
		start = total
	}
	end := min(start+limit, total)
	page := out[start:end]
	if store, e := a.pluginInstances(); e == nil {
		if counter, ok := store.(interface {
			InstalledCounts(context.Context, []string) (map[string]int, error)
		}); ok {
			ids := []string{}
			for _, d := range page {
				ids = append(ids, d.Manifest.ID)
			}
			counts, e := counter.InstalledCounts(r.Context(), ids)
			if e != nil {
				pluginV2Error(w, e)
				return
			}
			for i := range page {
				n := counts[page[i].Manifest.ID]
				page[i].InstalledCount = &n
			}
		}
	}
	write(w, 200, map[string]any{"items": page, "total": total})
}
func (a *API) pluginV2List(w http.ResponseWriter, r *http.Request) {
	start, limit, e := pluginPage(r)
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	s, e := a.pluginInstances()
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	var out []pluginv2.Instance
	var total int
	if filterable, ok := s.(interface {
		ListFiltered(context.Context, int, int, string) ([]pluginv2.Instance, int, error)
	}); ok {
		out, total, e = filterable.ListFiltered(r.Context(), start, limit, q)
	} else {
		out, e = s.List(r.Context(), start, limit)
		total = len(out)
	}
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	w.Header().Set("X-Total-Count", strconv.Itoa(total))
	if r.URL.Query().Get("format") == "paged" {
		pageNum := start/limit + 1
		write(w, 200, map[string]any{"items": out, "total": total, "page": pageNum, "pageSize": limit})
		return
	}
	write(w, 200, out)
}
func (a *API) pluginV2Operation(w http.ResponseWriter, r *http.Request) {
	var in pluginv2.Request
	if !decode(w, r, &in) {
		a.pluginOperationRejected(w, r, "invalid_plugin_request")
		return
	}
	s, e := a.pluginInstances()
	if e != nil {
		a.pluginOperationRejected(w, r, pluginOperationCode(e))
		pluginV2Error(w, e)
		return
	}
	account, e := a.sessionAccount(r)
	if e != nil {
		a.pluginOperationRejected(w, r, "unauthorized")
		fail(w, 401, "unauthorized", "请登录管理员")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	out, e := s.Apply(ctx, account.ID, in)
	if e != nil {
		a.pluginOperationRejected(w, r, pluginOperationCode(e))
		pluginV2Error(w, e)
		return
	}
	status := 200
	if in.Kind == pluginv2.Enable || in.Kind == pluginv2.Disable || in.Kind == pluginv2.Configure {
		status = 202
	}
	write(w, status, out)
}

type pluginConfiguration struct {
	Instance    pluginv2.Instance `json:"instance"`
	Config      contracts.Config  `json:"config"`
	Fingerprint string            `json:"fingerprint"`
}

func (a *API) pluginV2Inspect(w http.ResponseWriter, r *http.Request) {
	s, e := a.pluginInstances()
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	reader, ok := s.(interface {
		Configuration(context.Context, string) (pluginv2.Inspection, error)
	})
	if !ok {
		pluginV2Error(w, pluginv2.ErrUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	out, e := reader.Configuration(ctx, r.PathValue("id"))
	if e != nil {
		pluginV2Error(w, e)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, pluginConfiguration{Instance: out.Instance, Config: out.Config, Fingerprint: out.Fingerprint})
}

func pluginPage(r *http.Request) (int, int, error) {
	q, e := url.ParseQuery(r.URL.RawQuery)
	if e != nil {
		return 0, 0, pluginv2.ErrInvalid
	}
	page, e := queryInt(q, "page", 1, 1, 10001)
	limit, le := queryInt(q, "pageSize", 50, 1, 200)
	if e != nil || le != nil || (page-1)*limit > 10000 {
		return 0, 0, pluginv2.ErrInvalid
	}
	return (page - 1) * limit, limit, nil
}

func (a *API) pluginV2Resources(w http.ResponseWriter, r *http.Request) {
	write(w, 200, pluginv2.Resources())
}
