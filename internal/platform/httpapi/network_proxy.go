package httpapi

import (
	"context"
	"errors"
	"io"
	"media-tool/internal/modules/networkproxy"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (a *API) networkProxy(w http.ResponseWriter, r *http.Request) {
	if !a.integrationReady(w) {
		return
	}
	repo := networkproxy.Repository{DB: a.Deps.DB, Vault: a.Deps.Integrations.Repository.Vault}
	w.Header().Set("Cache-Control", "no-store")
	// ServeMux GET patterns also match HEAD; it must never enter the PUT path.
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		out, e := repo.Get(r.Context())
		if e != nil {
			fail(w, 503, "proxy_unavailable", "代理设置读取失败")
			return
		}
		write(w, 200, out)
		return
	}
	var in networkproxy.Update
	if !decode(w, r, &in) {
		return
	}
	out, e := repo.Save(r.Context(), in)
	if e != nil {
		code := 400
		if errors.Is(e, networkproxy.ErrRevision) {
			code = 409
		}
		fail(w, code, "proxy_save_failed", e.Error())
		return
	}
	write(w, 200, out)
}

func (a *API) testNetworkProxy(w http.ResponseWriter, r *http.Request) {
	if !a.integrationReady(w) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		Protocol string `json:"protocol"`
		Host     string `json:"host"`
		Port     int    `json:"port"`
	}
	if r.Body != nil {
		if err := decodeOptional(w, r, &in); err != nil {
			return
		}
	}
	host := strings.TrimSpace(in.Host)
	port := in.Port
	protocol := strings.TrimSpace(in.Protocol)
	if host == "" {
		repo := networkproxy.Repository{DB: a.Deps.DB, Vault: a.Deps.Integrations.Repository.Vault}
		rec, err := repo.Get(r.Context())
		if err != nil {
			fail(w, 503, "proxy_unavailable", "代理设置读取失败")
			return
		}
		if !rec.Configured || strings.TrimSpace(rec.Host) == "" || rec.Port <= 0 {
			fail(w, 400, "proxy_not_configured", "尚未配置网络代理地址")
			return
		}
		host = rec.Host
		port = rec.Port
		protocol = rec.Protocol
	}
	if protocol != "" && protocol != "http" && protocol != "socks5" {
		fail(w, 400, "invalid_proxy", "代理协议仅支持 http 或 socks5")
		return
	}
	if port < 1 || port > 65535 {
		fail(w, 400, "invalid_proxy", "代理端口须在 1–65535 之间")
		return
	}
	addr := net.JoinHostPort(strings.Trim(host, "[]"), strconv.Itoa(port))
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	start := time.Now()
	var dialer net.Dialer
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	latencyMs := time.Since(start).Milliseconds()
	if err != nil {
		msg, reason := classifyConnectError("", err)
		write(w, 200, map[string]any{
			"passed":    false,
			"latencyMs": latencyMs,
			"reason":    reason,
			"message":   "代理连通性测试失败：" + msg,
		})
		return
	}
	_ = conn.Close()
	write(w, 200, map[string]any{
		"passed":    true,
		"latencyMs": latencyMs,
		"message":   "代理端口连通正常",
	})
}

func decodeOptional(w http.ResponseWriter, r *http.Request, target any) error {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 16<<10))
	if err != nil {
		fail(w, 400, "invalid_json", "请求体读取失败")
		return err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return nil
	}
	r.Body = io.NopCloser(strings.NewReader(string(raw)))
	if !decode(w, r, target) {
		return errors.New("decode failed")
	}
	return nil
}
