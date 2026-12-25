package httpapi

import (
	"context"
	"encoding/json"
	"media-tool/internal/platform/database"
	"net/http"
	"os"
	"testing"
)

func TestDashboardSummaryOnboardingAndCounts(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated database")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(ctx, `SELECT current_database()`).Scan(&name); err != nil || name != "media_tool_test" {
		t.Fatal("test database required", name, err)
	}

	cleanup := func() {
		_, _ = db.Exec(ctx, `DELETE FROM integrations WHERE name LIKE 's12-dash-%'`)
		_, _ = db.Exec(ctx, `DELETE FROM site_definitions WHERE id='s12_dash_site'`)
	}
	cleanup()
	defer cleanup()

	h := New(cfg(), Dependencies{DB: db, AuthSessions: testSessionReader{}})

	fetchSteps := func() map[string]bool {
		t.Helper()
		w := invoke(h, http.MethodGet, "/api/v1/dashboard/summary", "", cfg().SessionKey)
		if w.Code != 200 {
			t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
		}
		var got struct {
			Data struct {
				Onboarding struct {
					Steps []dashboardOnboardingStep `json:"steps"`
				} `json:"onboarding"`
			} `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		m := make(map[string]bool, len(got.Data.Onboarding.Steps))
		for _, s := range got.Data.Onboarding.Steps {
			m[s.Key] = s.Done
		}
		return m
	}

	// Insert enabled healthy connections for storage, downloader, tmdb, and ptsite
	for _, row := range []struct {
		id, kind, name, state string
	}{
		{"11111111-1111-4111-8111-111111111111", "open115", "s12-dash-115", "ready"},
		{"22222222-2222-4222-8222-222222222222", "qbittorrent", "s12-dash-qb", "unchecked"},
		{"33333333-3333-4333-8333-333333333333", "tmdb", "s12-dash-tmdb", "ready"},
		{"44444444-4444-4444-8444-444444444444", "ptsite", "s12-dash-pt", "ready"},
	} {
		if _, err = db.Exec(ctx,
			`INSERT INTO integrations(id,kind,name,enabled,settings,credentials_ciphertext,last_check_state) VALUES($1::uuid,$2,$3,true,'{}'::jsonb,E'\\x00',$4)`,
			row.id, row.kind, row.name, row.state,
		); err != nil {
			t.Fatal(err)
		}
	}

	steps := fetchSteps()
	if !steps["storage"] || !steps["downloader"] || !steps["tmdb"] {
		t.Fatalf("expected storage/downloader/tmdb done=true, got %+v", steps)
	}

	// Mark qbittorrent failed -> downloader must become false (matching status card '连接异常').
	// Probes store "unavailable"; "failed" only exists in legacy rows.
	for _, state := range []string{"unavailable", "failed"} {
		if _, err = db.Exec(ctx, `UPDATE integrations SET last_check_state=$1 WHERE name='s12-dash-qb'`, state); err != nil {
			t.Fatal(err)
		}
		if steps = fetchSteps(); steps["downloader"] {
			t.Errorf("downloader state %s must report done=false, got %+v", state, steps)
		}
	}

	// Ensure sites step requires both loaded template in site_definitions and enabled ptsite account
	var existingDefs int
	if err = db.QueryRow(ctx, `SELECT count(*) FROM site_definitions`).Scan(&existingDefs); err != nil {
		t.Fatal(err)
	}
	if existingDefs == 0 {
		if steps["sites"] {
			t.Fatalf("expected sites=false when no site_definitions loaded, got %+v", steps)
		}
		if _, err = db.Exec(ctx, `INSERT INTO site_definitions(id,name,schema_name,source_commit,definition) VALUES('s12_dash_site','S12 Site','','test','{}'::jsonb)`); err != nil {
			t.Fatal(err)
		}
		steps = fetchSteps()
		if !steps["sites"] {
			t.Fatalf("expected sites=true once template and enabled ptsite both exist, got %+v", steps)
		}
	}
}
