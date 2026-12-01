package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"media-tool/internal/modules/accounts"
	"media-tool/internal/modules/idleupdate"
	"media-tool/internal/modules/integrations"
	"media-tool/internal/modules/onlineupdate"
	pluginv2 "media-tool/internal/modules/plugins/v2"
	"media-tool/internal/modules/updatecheck"
	"media-tool/internal/platform/auth"
	"media-tool/tests/fixtures"
)

func TestClassifyConnectErrorSanitizesAndClassifies(t *testing.T) {
	cases := []struct {
		name   string
		msg    string
		err    error
		reason string
	}{
		{"refused", "", errors.New("dial tcp 127.0.0.1:8085: connect: connection refused"), "refused"},
		{"timeout", "", context.DeadlineExceeded, "timeout"},
		{"unauthorized", "401 Unauthorized", nil, "unauthorized"},
		{"proxy", "", errors.New("proxyconnect tcp: http://user:secretpass@127.0.0.1:7890?token=abc failed"), "proxy"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			msg, reason := classifyConnectError(tc.msg, tc.err)
			if reason != tc.reason {
				t.Fatalf("got reason=%q want %q (msg=%q)", reason, tc.reason, msg)
			}
			if strings.Contains(msg, "secretpass") || strings.Contains(msg, "token=abc") {
				t.Fatalf("sensitive credential leaked in message: %q", msg)
			}
		})
	}
}

type fakeUnavailableUpdater struct{}

func (fakeUnavailableUpdater) IdleStatus(context.Context) (onlineupdate.Status, error) {
	return onlineupdate.Status{Available: false, Reason: "未挂载 docker.sock"}, nil
}
func (fakeUnavailableUpdater) Start(context.Context, string, string, string) (onlineupdate.Job, error) {
	return onlineupdate.Job{}, errors.New("unavailable")
}
func (fakeUnavailableUpdater) IdleTargetPreflight(context.Context, updatecheck.Release, bool) error {
	return errors.New("unavailable")
}
func (fakeUnavailableUpdater) JobsByActor(string) ([]onlineupdate.Job, error) {
	return nil, nil
}

type fakeAvailableUpdater struct{}

func (fakeAvailableUpdater) IdleStatus(context.Context) (onlineupdate.Status, error) {
	return onlineupdate.Status{Available: true}, nil
}
func (fakeAvailableUpdater) Start(context.Context, string, string, string) (onlineupdate.Job, error) {
	return onlineupdate.Job{}, errors.New("not called")
}
func (fakeAvailableUpdater) IdleTargetPreflight(context.Context, updatecheck.Release, bool) error {
	return nil
}
func (fakeAvailableUpdater) JobsByActor(string) ([]onlineupdate.Job, error) {
	return nil, nil
}

func TestS2IdleUpdateRejectsWhenUpdaterUnavailable(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	repo := accounts.Repository{DB: store.DB}
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, e := fixtures.Register(t, ctx, repo, "s2_idle_fixture", "synthetic-password", token); e != nil {
		t.Fatal(e)
	}
	if _, e := store.DB.Exec(ctx, `INSERT INTO idle_update_policy(singleton)VALUES(true) ON CONFLICT(singleton) DO NOTHING`); e != nil {
		t.Fatal(e)
	}
	h := New(c, Dependencies{
		DB:          store.DB,
		IdleUpdater: idleupdate.New(store.DB, fakeUnavailableUpdater{}, nil),
	})
	body := `{"enabled":true,"startTime":"02:00","endTime":"05:00","quietMinutes":30,"revision":1,"password":"synthetic-password","confirm":true}`
	req := httptest.NewRequest("PUT", "/api/v1/system/online-update/idle", strings.NewReader(body))
	req.Header.Set("X-Requested-With", "media-tool")
	req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 400 || !strings.Contains(w.Body.String(), "online_update_unavailable") {
		t.Fatalf("expected 400 online_update_unavailable, got %d %s", w.Code, w.Body.String())
	}
}

func TestS2PluginCatalogSearchQ(t *testing.T) {
	api := &API{Config: cfg()}
	wAll := httptest.NewRecorder()
	api.pluginV2Catalog(wAll, httptest.NewRequest("GET", "/api/v1/plugins/catalog?page=1&pageSize=50", nil))
	if wAll.Code != 200 {
		t.Fatalf("catalog all status=%d", wAll.Code)
	}
	var allResp struct {
		Data struct {
			Items []pluginv2.Definition `json:"items"`
			Total int                   `json:"total"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wAll.Body.Bytes(), &allResp); err != nil {
		t.Fatal(err)
	}
	if allResp.Data.Total == 0 {
		t.Skip("no built-in plugins in catalog")
	}
	targetID := allResp.Data.Items[0].Manifest.ID

	wFiltered := httptest.NewRecorder()
	api.pluginV2Catalog(wFiltered, httptest.NewRequest("GET", "/api/v1/plugins/catalog?page=1&pageSize=50&q="+targetID, nil))
	if wFiltered.Code != 200 {
		t.Fatalf("catalog filtered status=%d", wFiltered.Code)
	}
	var filtResp struct {
		Data struct {
			Items []pluginv2.Definition `json:"items"`
			Total int                   `json:"total"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wFiltered.Body.Bytes(), &filtResp); err != nil {
		t.Fatal(err)
	}
	if filtResp.Data.Total < 1 || filtResp.Data.Total > allResp.Data.Total {
		t.Fatalf("unexpected filtered total=%d (all=%d)", filtResp.Data.Total, allResp.Data.Total)
	}

	wNone := httptest.NewRecorder()
	api.pluginV2Catalog(wNone, httptest.NewRequest("GET", "/api/v1/plugins/catalog?q=no-such-plugin-xyz-999", nil))
	var noneResp struct {
		Data struct {
			Total int `json:"total"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wNone.Body.Bytes(), &noneResp); err != nil || noneResp.Data.Total != 0 {
		t.Fatalf("expected 0 results for bogus query, got %d %v", noneResp.Data.Total, err)
	}
}

func TestS2NetworkProxyConnectivityTest(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			_ = c.Close()
		}
	}()

	api := &API{
		Config: cfg(),
		Deps:   Dependencies{Integrations: &integrations.Manager{}},
	}
	reqBody := bytes.NewBufferString(`{"protocol":"http","host":"127.0.0.1","port":` + portStr + `}`)
	w := httptest.NewRecorder()
	api.testNetworkProxy(w, httptest.NewRequest("POST", "/api/v1/settings/network-proxy/test", reqBody))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"passed":true`) {
		t.Fatalf("expected passed=true, got %d %s", w.Code, w.Body.String())
	}

	// Test invalid port rejected
	wBad := httptest.NewRecorder()
	api.testNetworkProxy(wBad, httptest.NewRequest("POST", "/api/v1/settings/network-proxy/test", strings.NewReader(`{"protocol":"http","host":"127.0.0.1","port":99999}`)))
	if wBad.Code != 400 {
		t.Fatalf("expected 400 for invalid port, got %d", wBad.Code)
	}
}

func TestS2ManagementPaginationPageAndPageSize(t *testing.T) {
	w := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/api/v1/media-server/device-ips?page=3&pageSize=25", nil)
	start, limit, ok := managementPagination(w, req)
	if !ok || start != 50 || limit != 25 {
		t.Fatalf("got start=%d limit=%d ok=%v want 50,25,true", start, limit, ok)
	}
	// Ensure legacy startIndex + limit still works
	reqLegacy := httptest.NewRequest("GET", "/api/v1/media-server/device-ips?startIndex=10&limit=30", nil)
	start, limit, ok = managementPagination(w, reqLegacy)
	if !ok || start != 10 || limit != 30 {
		t.Fatalf("legacy got start=%d limit=%d ok=%v want 10,30,true", start, limit, ok)
	}
}

// Keep unused import check satisfied if accounts is used in future integration assertions.
var _ accounts.Account
