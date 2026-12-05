package httpapi

import (
	"encoding/json"
	"media-tool/internal/modules/accounts"
	"media-tool/internal/modules/jobs"
	"media-tool/internal/platform/auth"
	"media-tool/tests/fixtures"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestS19DashboardAndRuntimeSummaryExcludeRecoveredFailedJobs(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, err := fixtures.Register(t, ctx, accounts.Repository{DB: store.DB}, "s19_admin", "synthetic-password", token); err != nil {
		t.Fatal(err)
	}

	// Site A: 2 older failed jobs followed by 1 succeeded job -> auto-recovered (0 unresolved).
	// Site B: 1 failed job with no later succeeded job -> 1 unresolved.
	now := time.Now().UTC()
	for _, row := range []struct {
		id, state, accountID string
		at                   time.Time
	}{
		{jobs.UUID(), "failed", "site-a", now.Add(-3 * time.Hour)},
		{jobs.UUID(), "failed", "site-a", now.Add(-2 * time.Hour)},
		{jobs.UUID(), "succeeded", "site-a", now.Add(-1 * time.Hour)},
		{jobs.UUID(), "failed", "site-b", now.Add(-30 * time.Minute)},
	} {
		payload, _ := json.Marshal(map[string]string{"accountId": row.accountID})
		if _, err := store.DB.Exec(ctx, `INSERT INTO jobs(id,kind,queue,state,payload,created_at,updated_at)VALUES($1,'site.metrics.refresh','default',$2,$3,$4,$4)`, row.id, row.state, payload, row.at); err != nil {
			t.Fatal(err)
		}
	}

	h := New(c, Dependencies{DB: store.DB})

	// 1) /api/v1/dashboard/summary
	req := httptest.NewRequest("GET", "/api/v1/dashboard/summary", nil)
	req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatalf("dashboard summary status=%d body=%s", w.Code, w.Body.String())
	}
	var dash struct {
		Data struct {
			Pending struct {
				FailedJobs int `json:"failedJobs"`
			} `json:"pending"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &dash); err != nil {
		t.Fatal(err)
	}
	if dash.Data.Pending.FailedJobs != 1 {
		t.Fatalf("expected 1 unresolved failed job in dashboard summary, got %d (body=%s)", dash.Data.Pending.FailedJobs, w.Body.String())
	}

	// 2) /api/v1/system/runtime-summary
	req2 := httptest.NewRequest("GET", "/api/v1/system/runtime-summary", nil)
	req2.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
	w2 := httptest.NewRecorder()
	h.ServeHTTP(w2, req2)
	if w2.Code != 200 {
		t.Fatalf("runtime summary status=%d body=%s", w2.Code, w2.Body.String())
	}
	var rt struct {
		Data struct {
			Daily map[string]int64 `json:"daily"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w2.Body.Bytes(), &rt); err != nil {
		t.Fatal(err)
	}
	if rt.Data.Daily["failedJobs"] != 1 {
		t.Fatalf("expected 1 unresolved failed job in runtime summary, got %d (body=%s)", rt.Data.Daily["failedJobs"], w2.Body.String())
	}
}
