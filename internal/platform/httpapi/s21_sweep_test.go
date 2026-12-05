package httpapi

import (
	"encoding/json"
	"fmt"
	"media-tool/internal/modules/accounts"
	"media-tool/internal/modules/jobs"
	"media-tool/internal/platform/auth"
	"media-tool/tests/fixtures"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestS21PaginationAndCrossPageConsistency500Rows(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, err := fixtures.Register(t, ctx, accounts.Repository{DB: store.DB}, "s21_admin", "synthetic-password", token); err != nil {
		t.Fatal(err)
	}

	// Seed 520 jobs in media_tool_test: 300 succeeded, 150 pending, 70 unresolved failed.
	now := time.Now().UTC()
	for i := 0; i < 520; i++ {
		state := "succeeded"
		if i < 70 {
			state = "failed"
		} else if i < 220 {
			state = "pending"
		}
		payload, _ := json.Marshal(map[string]string{"accountId": fmt.Sprintf("s21-acct-%03d", i)})
		at := now.Add(-time.Duration(i) * time.Second)
		if _, err := store.DB.Exec(ctx, `INSERT INTO jobs(id,kind,queue,state,payload,created_at,updated_at)VALUES($1,'site.metrics.refresh','default',$2,$3,$4,$4)`, jobs.UUID(), state, payload, at); err != nil {
			t.Fatal(err)
		}
	}

	h := New(c, Dependencies{DB: store.DB})

	// 1) Unauthenticated request must return 401
	unauth := httptest.NewRecorder()
	h.ServeHTTP(unauth, httptest.NewRequest("GET", "/api/v1/jobs/browse?state=pending&page=1&pageSize=50", nil))
	if unauth.Code != 401 {
		t.Fatalf("expected 401 for unauthenticated /api/v1/jobs/browse, got %d", unauth.Code)
	}

	getAuth := func(path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("GET %s status=%d body=%s", path, w.Code, w.Body.String())
		}
		return w
	}

	// 2) Pagination across 150 pending jobs (pageSize=50 -> 3 full pages, page 4 empty)
	type browseResp struct {
		Data struct {
			Total int               `json:"total"`
			Items []json.RawMessage `json:"items"`
		} `json:"data"`
	}
	var p1, p3, p4 browseResp
	if err := json.Unmarshal(getAuth("/api/v1/jobs/browse?state=pending&page=1&pageSize=50").Body.Bytes(), &p1); err != nil {
		t.Fatal(err)
	}
	if p1.Data.Total != 150 || len(p1.Data.Items) != 50 {
		t.Fatalf("pending page 1 expected total=150 items=50, got total=%d items=%d", p1.Data.Total, len(p1.Data.Items))
	}
	if err := json.Unmarshal(getAuth("/api/v1/jobs/browse?state=pending&page=3&pageSize=50").Body.Bytes(), &p3); err != nil {
		t.Fatal(err)
	}
	if p3.Data.Total != 150 || len(p3.Data.Items) != 50 {
		t.Fatalf("pending page 3 expected total=150 items=50, got total=%d items=%d", p3.Data.Total, len(p3.Data.Items))
	}
	if err := json.Unmarshal(getAuth("/api/v1/jobs/browse?state=pending&page=4&pageSize=50").Body.Bytes(), &p4); err != nil {
		t.Fatal(err)
	}
	if len(p4.Data.Items) != 0 {
		t.Fatalf("pending page 4 expected 0 items, got %d", len(p4.Data.Items))
	}

	// 3) Cross-page consistency: jobs/browse?state=failed == dashboard/summary == system/runtime (all 70)
	var failedBrowse browseResp
	if err := json.Unmarshal(getAuth("/api/v1/jobs/browse?state=failed&page=1&pageSize=20").Body.Bytes(), &failedBrowse); err != nil {
		t.Fatal(err)
	}
	var dash struct {
		Data struct {
			Pending struct {
				FailedJobs int `json:"failedJobs"`
			} `json:"pending"`
		} `json:"data"`
	}
	if err := json.Unmarshal(getAuth("/api/v1/dashboard/summary").Body.Bytes(), &dash); err != nil {
		t.Fatal(err)
	}
	var rt struct {
		Data struct {
			Daily map[string]int64 `json:"daily"`
		} `json:"data"`
	}
	if err := json.Unmarshal(getAuth("/api/v1/system/runtime").Body.Bytes(), &rt); err != nil {
		t.Fatal(err)
	}
	if failedBrowse.Data.Total != 70 || dash.Data.Pending.FailedJobs != 70 || rt.Data.Daily["failedJobs"] != 70 {
		t.Fatalf("cross-page failedJobs mismatch: browse=%d dash=%d runtime=%d (want 70)", failedBrowse.Data.Total, dash.Data.Pending.FailedJobs, rt.Data.Daily["failedJobs"])
	}
}
