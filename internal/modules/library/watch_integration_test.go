package library

import (
	"context"
	"errors"
	"google.golang.org/grpc"
	pb "media-tool/internal/adapters/clouddrive2/proto"
	"media-tool/internal/modules/storage"
	"net"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"media-tool/internal/adapters/clouddrive2"
	"media-tool/internal/modules/integrations"
	"media-tool/internal/platform/config"
	"media-tool/internal/platform/database"
	"media-tool/internal/platform/secrets"
)

func TestCloudHintsAreDurableScopedDebouncedAndNeverDeleteIndex(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dbname string
	if err = db.QueryRow(ctx, `SELECT current_database()`).Scan(&dbname); err != nil || dbname != "media_tool_test" {
		t.Fatal("isolated media_tool_test required")
	}
	vault, _ := secrets.New(strings.Repeat("a", 64))
	m := integrations.NewManager(integrations.Repository{DB: db, Vault: vault}, config.Config{})
	defer m.Close()
	c, err := m.Repository.Save(ctx, "", integrations.Input{Kind: "clouddrive2", Name: "owned change fixture", Enabled: true, Settings: map[string]any{"endpoint": "http://127.0.0.1:9", "cloudRoot": "/115/ChangesFixture"}, Secrets: map[string]string{"token": "owned-fixture"}})
	if err != nil {
		t.Fatal(err)
	}
	// Delete only fixture descendants; do not reset an unrelated DB or media row.
	defer func() {
		db.Exec(ctx, `DELETE FROM jobs WHERE idempotency_key LIKE 'library.scan:%' AND payload->>'scanId' IN (SELECT id::text FROM library_scans WHERE integration_id=$1)`, c.ID)
		db.Exec(ctx, `DELETE FROM library_scan_schedules WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM library_scans WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM integrations WHERE id=$1`, c.ID)
	}()
	e := Engine{DB: db, Connections: m}
	a, err := e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/ChangesFixture/A", Enabled: true, Cron: "*/5 * * * *", WatchChanges: true})
	if err != nil {
		t.Fatal(err)
	}
	b, err := e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/ChangesFixture/B", Enabled: true, Cron: "*/5 * * * *", WatchChanges: true})
	if err != nil {
		t.Fatal(err)
	}
	off, err := e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/ChangesFixture/Off", Enabled: false, Cron: "*/5 * * * *", WatchChanges: true})
	if err != nil {
		t.Fatal(err)
	}
	periodic, err := e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/ChangesFixture/Periodic", Enabled: true, Cron: "*/5 * * * *"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `UPDATE library_scan_schedules SET next_run_at=now()+interval '1 hour' WHERE integration_id=$1`, c.ID); err != nil {
		t.Fatal(err)
	}
	read := func(id string) *time.Time {
		var v *time.Time
		if err := db.QueryRow(ctx, `SELECT change_scan_after FROM library_scan_schedules WHERE id=$1`, id).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	var assetsBefore, assetsAfter int64
	db.QueryRow(ctx, `SELECT count(*) FROM media_assets`).Scan(&assetsBefore)
	hint := clouddrive2.FileChange{Path: a.Root + "/one.mkv", NewPath: b.Root + "/renamed.mkv"}
	if err = e.recordChange(ctx, c.ID, c.Revision, &hint); err != nil {
		t.Fatal(err)
	}
	first := read(a.ID)
	if first == nil || read(b.ID) == nil || read(off.ID) != nil || read(periodic.ID) != nil {
		t.Fatal("scope or opt-in lost")
	}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := e.recordChange(ctx, c.ID, c.Revision, &hint); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if !read(a.ID).Equal(*first) {
		t.Fatal("event storm postponed debounce")
	}
	unrelated := clouddrive2.FileChange{Path: "/115/OtherLibrary/other.mkv"}
	if err = e.recordChange(ctx, c.ID, c.Revision, &unrelated); err != nil {
		t.Fatal(err)
	}
	if err = e.Schedule(ctx); err != nil {
		t.Fatal(err)
	}
	var count int
	db.QueryRow(ctx, `SELECT count(*) FROM library_scans WHERE integration_id=$1`, c.ID).Scan(&count)
	if count != 0 {
		t.Fatal("debounce bypassed")
	}
	_, err = db.Exec(ctx, `UPDATE library_scan_schedules SET change_scan_after=now()-interval '1 second' WHERE id IN ($1,$2)`, a.ID, b.ID)
	if err != nil {
		t.Fatal(err)
	}
	// Events received while a traversal is already active must cause a subsequent
	// scan, not be discarded by Start's idempotent existing-ID result.
	active, err := e.Start(ctx, a.Root)
	if err != nil {
		t.Fatal(err)
	}
	if err = e.Schedule(ctx); err != nil {
		t.Fatal(err)
	}
	db.QueryRow(ctx, `SELECT count(*) FROM library_scans WHERE integration_id=$1`, c.ID).Scan(&count)
	if count != 2 || read(a.ID) == nil || read(b.ID) != nil {
		t.Fatal("in-flight dirty hint lost", count)
	}
	if _, err = db.Exec(ctx, `UPDATE library_scans SET state='succeeded' WHERE id=$1`, active); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `UPDATE library_scan_schedules SET change_scan_after=now()-interval '1 second' WHERE id=$1`, a.ID); err != nil {
		t.Fatal(err)
	}
	if err = e.Schedule(ctx); err != nil {
		t.Fatal(err)
	}
	if read(a.ID) != nil {
		t.Fatal("new scan did not consume hint")
	}
	var next string
	db.QueryRow(ctx, `SELECT last_scan_id::text FROM library_scan_schedules WHERE id=$1`, a.ID).Scan(&next)
	if next == active || next == "" {
		t.Fatal("did not admit genuinely new scan")
	}
	if err = e.recordChange(ctx, c.ID, c.Revision, &hint); err != nil {
		t.Fatal(err)
	}
	a.Enabled = false
	if _, err = e.SaveSchedule(ctx, a); err != nil {
		t.Fatal(err)
	}
	if read(a.ID) != nil {
		t.Fatal("disable retained event trigger")
	}
	if err = e.recordChange(ctx, c.ID, c.Revision, &hint); err != nil || read(a.ID) != nil {
		t.Fatal("stopped schedule received event")
	}
	if _, err = db.Exec(ctx, `UPDATE library_scan_schedules SET change_scan_after=NULL WHERE integration_id=$1`, c.ID); err != nil {
		t.Fatal(err)
	}
	current, err := m.Repository.Get(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	changed, err := m.Repository.Save(ctx, c.ID, integrations.Input{Kind: c.Kind, Name: c.Name, Enabled: true, Settings: current.Record.Settings, Revision: current.Record.Revision})
	if err != nil {
		t.Fatal(err)
	}
	if err = e.recordChange(ctx, c.ID, c.Revision, &hint); err != nil || read(b.ID) != nil {
		t.Fatal("stale connection event applied")
	}
	// Reconnect lacks a server replay cursor; mark only opted-in current roots.
	if err = e.recordChange(ctx, c.ID, changed.Revision, nil); err != nil || read(b.ID) == nil || read(periodic.ID) != nil {
		t.Fatal("reconnect reconciliation absent")
	}
	// A changed configured root must not admit hints for historical scopes.
	currentRoot, _ := m.Repository.Get(ctx, c.ID)
	movedSettings := map[string]any{"endpoint": currentRoot.String("endpoint"), "cloudRoot": "/115/NewAllowedRoot"}
	moved, err := m.Repository.Save(ctx, c.ID, integrations.Input{Kind: c.Kind, Name: c.Name, Enabled: true, Settings: movedSettings, Revision: currentRoot.Record.Revision})
	if err != nil {
		t.Fatal(err)
	}
	db.Exec(ctx, `UPDATE library_scan_schedules SET change_scan_after=NULL WHERE integration_id=$1`, c.ID)
	if err = e.recordChange(ctx, c.ID, moved.Revision, nil); err != nil || read(b.ID) != nil {
		t.Fatal("old scope survived allowed-root edit")
	}
	db.QueryRow(ctx, `SELECT count(*) FROM media_assets`).Scan(&assetsAfter)
	if assetsAfter != assetsBefore {
		t.Fatal("push hint changed assets")
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if err = e.recordChange(cancelled, c.ID, changed.Revision, &hint); !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled write not stopped", err)
	}
}

func TestChangeTouchBoundsAndRenameAncestors(t *testing.T) {
	for _, tc := range []struct {
		root string
		h    clouddrive2.FileChange
		want bool
	}{
		{"/115/A", clouddrive2.FileChange{Path: "/115/A/file.mkv"}, true},
		{"/115/A", clouddrive2.FileChange{Path: "/115/A-other/file.mkv"}, false},
		{"/115/A", clouddrive2.FileChange{Path: "/115/elsewhere/a", NewPath: "/115/A/new"}, true},
		{"/115/A/subtree", clouddrive2.FileChange{Path: "/115/A", NewPath: "/115/Renamed", Directory: true}, true},
		{"/115/A", clouddrive2.FileChange{Path: "/115/A/../other"}, false},
	} {
		if got := changeTouches(tc.root, tc.h); got != tc.want {
			t.Fatal(tc, got)
		}
	}
}

func TestUnsupportedPushDoesNotStartUnrequestedScanAndKeepsPeriodicSchedule(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PG required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var databaseName string
	db.QueryRow(ctx, `SELECT current_database()`).Scan(&databaseName)
	if databaseName != "media_tool_test" {
		t.Fatal("isolated media_tool_test required")
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := grpc.NewServer()
	pb.RegisterCloudDriveFileSrvServer(server, &fixtureCloud{})
	go server.Serve(listener)
	defer server.Stop()
	vault, _ := secrets.New(strings.Repeat("a", 64))
	m := integrations.NewManager(integrations.Repository{DB: db, Vault: vault}, config.Config{})
	defer m.Close()
	c, err := m.Repository.Save(ctx, "", integrations.Input{Kind: "clouddrive2", Name: "owned unsupported push fixture", Enabled: true, Settings: map[string]any{"endpoint": "http://" + listener.Addr().String(), "cloudRoot": "/115/Media"}, Secrets: map[string]string{"token": "owned-test"}})
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		db.Exec(ctx, `DELETE FROM jobs WHERE payload->>'scanId' IN(SELECT id::text FROM library_scans WHERE integration_id=$1)`, c.ID)
		db.Exec(ctx, `DELETE FROM library_scan_schedules WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM library_scans WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM integrations WHERE id=$1`, c.ID)
	}()
	e := Engine{DB: db, Connections: m}
	if err = e.WatchWindow(ctx); err != nil {
		t.Fatal("no opt-in unexpectedly called RPC", err)
	}
	s, err := e.SaveSchedule(ctx, ScheduleConfig{Enabled: true, Cron: "*/5 * * * *", WatchChanges: true})
	if err != nil {
		t.Fatal(err)
	}
	if err = e.WatchWindow(ctx); !errors.Is(err, storage.ErrUnsupported) {
		t.Fatal("RPC capability lied", err)
	}
	list, err := e.Schedules(ctx)
	if err != nil || len(list) != 1 || list[0].WatchState != "unsupported" || list[0].ChangeScanAfter != nil {
		t.Fatal("unsupported stream created dirty hint", list, err)
	}
	db.Exec(ctx, `UPDATE library_scan_schedules SET next_run_at=now()-interval '1 minute' WHERE id=$1`, s.ID)
	if err = e.Schedule(ctx); err != nil {
		t.Fatal("periodic reconciliation stopped", err)
	}
	var scan string
	if err = db.QueryRow(ctx, `SELECT last_scan_id::text FROM library_scan_schedules WHERE id=$1`, s.ID).Scan(&scan); err != nil || scan == "" {
		t.Fatal("periodic scan not admitted", err)
	}
}

// Reconnects happen about every 75 seconds. They must not turn into a full
// traversal each time, while real changes keep the ten second debounce.
func TestReconnectReconciliationIsRateLimitedWithoutDelayingRealChanges(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dbname string
	if err = db.QueryRow(ctx, `SELECT current_database()`).Scan(&dbname); err != nil || dbname != "media_tool_test" {
		t.Fatal("isolated media_tool_test required")
	}
	vault, _ := secrets.New(strings.Repeat("a", 64))
	m := integrations.NewManager(integrations.Repository{DB: db, Vault: vault}, config.Config{})
	defer m.Close()
	c, err := m.Repository.Save(ctx, "", integrations.Input{Kind: "clouddrive2", Name: "owned reconnect fixture", Enabled: true, Settings: map[string]any{"endpoint": "http://127.0.0.1:9", "cloudRoot": "/115/Reconnect"}, Secrets: map[string]string{"token": "owned-fixture"}})
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		db.Exec(ctx, `DELETE FROM jobs WHERE payload->>'scanId' IN (SELECT id::text FROM library_scans WHERE integration_id=$1)`, c.ID)
		db.Exec(ctx, `DELETE FROM library_scan_schedules WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM library_scans WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM integrations WHERE id=$1`, c.ID)
	}()
	e := Engine{DB: db, Connections: m}
	s, err := e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/Reconnect", Enabled: true, Cron: "0 0 1 1 *", WatchChanges: true})
	if err != nil {
		t.Fatal(err)
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Seconds until the pending trigger, or nil when nothing is pending.
	due := func() *float64 {
		t.Helper()
		var v *float64
		if err := db.QueryRow(ctx, `SELECT extract(epoch FROM change_scan_after-now())::float8 FROM library_scan_schedules WHERE id=$1`, s.ID).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	wantDue := func(what string, low, high float64) {
		t.Helper()
		if v := due(); v == nil || *v < low || *v > high {
			got := "none"
			if v != nil {
				got = time.Duration(*v * float64(time.Second)).String()
			}
			t.Fatalf("%s: due in %s, want %.0f-%.0fs", what, got, low, high)
		}
	}
	scans := func() (n int) {
		t.Helper()
		if err := db.QueryRow(ctx, `SELECT count(*) FROM library_scans WHERE integration_id=$1`, c.ID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	reconnect := func() {
		t.Helper()
		if err := e.recordChange(ctx, c.ID, c.Revision, nil); err != nil {
			t.Fatal(err)
		}
	}
	change := func() {
		t.Helper()
		if err := e.recordChange(ctx, c.ID, c.Revision, &clouddrive2.FileChange{Path: "/115/Reconnect/new.mkv"}); err != nil {
			t.Fatal(err)
		}
	}
	tick := func() {
		t.Helper()
		if err := e.Schedule(ctx); err != nil {
			t.Fatal(err)
		}
	}
	fire := func() {
		t.Helper()
		exec(`UPDATE library_scan_schedules SET change_scan_after=now()-interval '1 second' WHERE id=$1`, s.ID)
		tick()
	}
	finish := func(ago string) {
		t.Helper()
		exec(`UPDATE library_scans SET state='succeeded',completed_at=now()-$2::interval,updated_at=now()-$2::interval WHERE integration_id=$1`, c.ID, ago)
	}

	reconnect()
	wantDue("first reconnect without any scan", 5, 11)
	fire()
	if scans() != 1 {
		t.Fatal("first reconciliation not admitted")
	}
	finish("1 minute")
	reconnect()
	wantDue("reconnect one minute after a scan", 13*60, 14*60+5)
	reconnect()
	wantDue("repeated reconnect does not postpone", 13*60, 14*60+5)
	change()
	wantDue("real change overrides the deferred reconciliation", 5, 11)
	reconnect()
	wantDue("reconnect does not delay a real change", 5, 11)
	fire()
	if scans() != 2 || due() != nil {
		t.Fatal("real change did not start a scan", scans())
	}

	// A traversal longer than the interval must not be followed back to back.
	reconnect()
	fire()
	wantDue("reconnect during an active scan waits a full interval", 14*60, 15*60+5)
	finish("1 minute")
	fire()
	if scans() != 2 {
		t.Fatal("reconnect scanned again right after a scan finished")
	}
	wantDue("re-evaluated against the finished scan", 13*60, 14*60+5)
	finish("16 minutes")
	fire()
	if scans() != 3 {
		t.Fatal("deferred reconciliation was dropped")
	}

	// A real change during an active scan still retries every 20 seconds.
	change()
	fire()
	wantDue("real change during an active scan", 15, 21)
	fire()
	wantDue("still pending while that scan runs", 15, 21)
	finish("0 seconds")
	fire()
	if scans() != 4 {
		t.Fatal("real change after an active scan was deferred")
	}

	// A periodic tick that only finds the running scan keeps the pending change.
	change()
	exec(`UPDATE library_scan_schedules SET next_run_at=now()-interval '1 second' WHERE id=$1`, s.ID)
	tick()
	if due() == nil {
		t.Fatal("periodic tick swallowed a pending change")
	}
}

func TestSaveScheduleEditsDisablesAndReportsConflicts(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dbname string
	if err = db.QueryRow(ctx, `SELECT current_database()`).Scan(&dbname); err != nil || dbname != "media_tool_test" {
		t.Fatal("isolated media_tool_test required")
	}
	vault, _ := secrets.New(strings.Repeat("a", 64))
	m := integrations.NewManager(integrations.Repository{DB: db, Vault: vault}, config.Config{})
	defer m.Close()
	c, err := m.Repository.Save(ctx, "", integrations.Input{Kind: "clouddrive2", Name: "owned schedule fixture", Enabled: true, Settings: map[string]any{"endpoint": "http://127.0.0.1:9", "cloudRoot": "/115/Schedules"}, Secrets: map[string]string{"token": "owned-fixture"}})
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		db.Exec(ctx, `DELETE FROM library_scan_schedules WHERE integration_id=$1`, c.ID)
		db.Exec(ctx, `DELETE FROM integrations WHERE id=$1`, c.ID)
	}()
	e := Engine{DB: db, Connections: m}
	created, err := e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/Schedules/A", Enabled: true, Cron: "*/30 * * * *"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = e.SaveSchedule(ctx, ScheduleConfig{Root: "/115/Schedules/A", Enabled: true, Cron: "0 * * * *"}); !errors.Is(err, ErrScheduleExists) {
		t.Fatal("duplicate root must be reported as such", err)
	}
	edit := created
	edit.Cron, edit.WatchChanges = "0 * * * *", true
	edited, err := e.SaveSchedule(ctx, edit)
	if err != nil || edited.Revision != created.Revision+1 || !edited.WatchChanges || edited.Cron != "0 * * * *" {
		t.Fatal("edit lost", edited, err)
	}
	if _, err = e.SaveSchedule(ctx, edit); !errors.Is(err, ErrScheduleChanged) {
		t.Fatal("stale revision must be a conflict", err)
	}
	// Stopping a plan must stay possible after the scan root moved away from it.
	current, err := m.Repository.Get(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = m.Repository.Save(ctx, c.ID, integrations.Input{Kind: c.Kind, Name: c.Name, Enabled: true, Settings: map[string]any{"endpoint": "http://127.0.0.1:9", "cloudRoot": "/115/Elsewhere"}, Revision: current.Record.Revision}); err != nil {
		t.Fatal(err)
	}
	if _, err = e.SaveSchedule(ctx, edited); err == nil {
		t.Fatal("enabled plan outside the allowed root accepted")
	}
	edited.Enabled = false
	stopped, err := e.SaveSchedule(ctx, edited)
	if err != nil || stopped.Enabled || stopped.WatchState != "disabled" {
		t.Fatal("cannot disable plan", stopped, err)
	}
}
