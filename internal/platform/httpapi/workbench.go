package httpapi

import (
	"errors"
	"media-tool/internal/modules/releasename"
	"media-tool/internal/modules/settings"
	"media-tool/internal/platform/logging"
	"net/http"
	"strconv"
	"time"
)

func (a *API) getApplicationSettings(w http.ResponseWriter, r *http.Request) {
	v, err := (settings.Repository{DB: a.Deps.DB}).Get(r.Context())
	if err != nil {
		fail(w, 503, "settings_unavailable", "系统设置不可用")
		return
	}
	write(w, 200, v)
}
func (a *API) saveApplicationSettings(w http.ResponseWriter, r *http.Request) {
	var in settings.Record
	if !decode(w, r, &in) {
		return
	}
	if a.Deps.DB == nil {
		fail(w, 503, "settings_unavailable", "数据库不可用")
		return
	}
	current, readErr := (settings.Repository{DB: a.Deps.DB}).Get(r.Context())
	if readErr != nil {
		fail(w, 503, "settings_unavailable", "设置不可用")
		return
	}
	if current.Value.Access != in.Value.Access {
		fail(w, 400, "domain_endpoint_required", "请在访问与域名分组保存域名")
		return
	}
	if in.Value.Logging.DebugUntil.After(time.Now().Add(24*time.Hour + time.Minute)) {
		fail(w, 400, "invalid_log_policy", "Debug 最多开启 24 小时")
		return
	}
	v, err := (settings.Repository{DB: a.Deps.DB}).Save(r.Context(), in.Value, in.Revision)
	if errors.Is(err, settings.ErrRevision) {
		fail(w, 409, "settings_changed", "设置已更新，请刷新后重试")
		return
	}
	if err != nil {
		fail(w, 400, "invalid_settings", "模板或缓存有效期无效，请核对变量及范围")
		return
	}
	if a.Deps.Logs != nil {
		a.Deps.Logs.ApplyPolicy(v.Value.Logging, time.Now())
	}
	a.Deps.Logger.Info("application settings updated")
	write(w, 200, v)
}
func (a *API) parseReleaseName(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &in) {
		return
	}
	if len(in.Name) > 2048 || in.Name == "" {
		fail(w, 400, "invalid_name", "文件名无效")
		return
	}
	hint, messages := releasename.Parse(in.Name), []string{}
	if store, e := a.pluginExtensionStore(); e == nil {
		hint = store.RecognizeName(r.Context(), in.Name)
	}
	write(w, 200, map[string]any{"hint": hint, "pluginMessages": messages})
}
func (a *API) logsSummary(w http.ResponseWriter, r *http.Request) {
	if a.Deps.Logs == nil {
		fail(w, 503, "logs_unavailable", "日志存储未启动")
		return
	}
	v, err := a.Deps.Logs.Stats()
	if err != nil {
		fail(w, 503, "logs_unavailable", "日志状态不可用")
		return
	}
	write(w, 200, v)
}
func (a *API) readLogs(w http.ResponseWriter, r *http.Request) {
	if a.Deps.Logs == nil {
		fail(w, 503, "logs_unavailable", "日志存储未启动")
		return
	}
	q := r.URL.Query()
	if q.Has("page") || q.Has("pageSize") {
		page, pe := queryInt(q, "page", 1, 1, 1000)
		size, se := queryInt(q, "pageSize", 100, 1, 500)
		if pe != nil || se != nil {
			fail(w, 400, "invalid_limit", "页码或条数无效")
			return
		}
		out, err := a.Deps.Logs.Query(r.Context(), logging.Query{Level: q.Get("level"), Page: page, PageSize: size})
		if err != nil {
			fail(w, 400, "logs_unavailable", "日志查询失败，级别或条数无效")
			return
		}
		write(w, 200, map[string]any{
			"items":    out.Items,
			"total":    out.Total,
			"page":     page,
			"pageSize": size,
			"hasNext":  page*size < out.Total,
		})
		return
	}
	limit := 100
	if raw := q.Get("limit"); raw != "" {
		n, e := strconv.Atoi(raw)
		if e != nil {
			fail(w, 400, "invalid_limit", "条数无效")
			return
		}
		limit = n
	}
	v, err := a.Deps.Logs.Read(q.Get("level"), limit)
	if err != nil {
		fail(w, 400, "logs_unavailable", "日志查询失败，级别或条数无效")
		return
	}
	write(w, 200, v)
}
func (a *API) queryLogs(w http.ResponseWriter, r *http.Request) {
	if a.Deps.Logs == nil {
		fail(w, 503, "logs_unavailable", "日志存储未启动")
		return
	}
	values := r.URL.Query()
	q := logging.Query{Instance: values.Get("instance"), Keyword: values.Get("keyword"), Level: values.Get("level"), Module: values.Get("module"), Page: 1, PageSize: 200}
	for key, target := range map[string]*int{"page": &q.Page, "pageSize": &q.PageSize} {
		if raw := values.Get(key); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil {
				fail(w, 400, "invalid_log_query", "日志页码或条数无效")
				return
			}
			*target = n
		}
	}
	for key, target := range map[string]*time.Time{"from": &q.From, "to": &q.To, "before": &q.Before} {
		if raw := values.Get(key); raw != "" {
			v, err := time.Parse(time.RFC3339Nano, raw)
			if err != nil {
				fail(w, 400, "invalid_log_query", "日志时间格式无效")
				return
			}
			*target = v
		}
	}
	if err := q.Validate(); err != nil {
		fail(w, 400, "invalid_log_query", "日志筛选、时间范围或页码无效")
		return
	}
	if !q.Before.IsZero() && q.Before.After(time.Now().Add(time.Minute)) {
		fail(w, 400, "invalid_log_query", "日志查询截止时间无效")
		return
	}
	result, err := a.Deps.Logs.Query(r.Context(), q)
	if err != nil {
		fail(w, 503, "logs_unavailable", "日志读取失败，请刷新重试")
		return
	}
	write(w, 200, result)
}
func (a *API) clearLogs(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Confirm bool `json:"confirm"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !in.Confirm || a.Deps.Logs == nil {
		fail(w, 400, "confirmation_required", "请明确确认清理程序文件日志")
		return
	}
	if err := a.Deps.Logs.Clear(); err != nil {
		fail(w, 503, "logs_clear_failed", "清理未确认成功")
		return
	}
	a.Deps.Logger.Info("application file logs cleared by administrator")
	write(w, 200, map[string]bool{"cleared": true, "auditPreserved": true})
}

// Retained API clients receive a bounded debug session too; no indefinite bypass.
func (a *API) setLogLevel(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Level string `json:"level"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Level != "info" && in.Level != "debug" {
		fail(w, 400, "invalid_log_level", "支持 info/debug；Debug 一小时后自动关闭")
		return
	}
	repo := settings.Repository{DB: a.Deps.DB}
	if a.Deps.DB == nil || a.Deps.Logs == nil {
		fail(w, 503, "logs_unavailable", "日志设置不可用")
		return
	}
	v, e := repo.Get(r.Context())
	if e != nil {
		fail(w, 503, "logs_unavailable", "日志设置不可用")
		return
	}
	v.Value.Logging.DebugUntil = time.Time{}
	if in.Level == "debug" {
		v.Value.Logging.DebugUntil = time.Now().Add(time.Hour)
	}
	v, e = repo.Save(r.Context(), v.Value, v.Revision)
	if e != nil {
		fail(w, 409, "settings_changed", "设置已更新，请刷新后重试")
		return
	}
	a.Deps.Logs.ApplyPolicy(v.Value.Logging, time.Now())
	write(w, 200, v.Value.Logging)
}
