package httpapi

import (
	"context"
	"encoding/json"
	"io"
	pb "media-tool/internal/adapters/clouddrive2/proto"
	"media-tool/internal/modules/accounts"
	"media-tool/internal/modules/integrations"
	"media-tool/internal/modules/jobs"
	"media-tool/internal/modules/onlineupdate"
	"media-tool/internal/modules/updatecheck"
	"media-tool/internal/platform/auth"
	"media-tool/internal/platform/buildinfo"
	"media-tool/internal/platform/secrets"
	"media-tool/tests/fixtures"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type s19RoundTripFunc func(*http.Request) (*http.Response, error)

func (f s19RoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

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

	vault, err := secrets.New(strings.Repeat("9", 64))
	if err != nil {
		t.Fatal(err)
	}
	mgr := integrations.NewManager(integrations.Repository{DB: store.DB, Vault: vault}, c)
	defer mgr.Close()
	h := New(c, Dependencies{DB: store.DB, Integrations: mgr})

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

	// 2) /api/v1/system/runtime
	req2 := httptest.NewRequest("GET", "/api/v1/system/runtime", nil)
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

func TestS19OnlineUpdateAcceptsDigestPayload(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, err := fixtures.Register(t, ctx, accounts.Repository{DB: store.DB}, "s19_admin", "synthetic-password", token); err != nil {
		t.Fatal(err)
	}

	digest := "sha256:" + strings.Repeat("b", 64)
	meta := updatecheck.Metadata{
		Version:       "99.0.0",
		Commit:        strings.Repeat("a", 40),
		Digest:        digest,
		Schema:        buildinfo.Schema,
		MinimumSchema: buildinfo.Schema,
		Repository:    updatecheck.Repository,
		Platform:      "linux/amd64",
	}
	releaseBody, err := updatecheck.ReleaseBody("S19 测试发布说明", meta)
	if err != nil {
		t.Fatal(err)
	}
	checker := updatecheck.New(store.DB, nil)
	checker.Client = &http.Client{
		Transport: s19RoundTripFunc(func(r *http.Request) (*http.Response, error) {
			var payload map[string]any
			switch {
			case strings.Contains(r.URL.Host, "api.github.com"):
				payload = map[string]any{
					"tag_name":     "v99.0.0",
					"body":         releaseBody,
					"published_at": time.Now().Add(-time.Hour).UTC().Format(time.RFC3339),
				}
			case strings.Contains(r.URL.Host, "hub.docker.com"):
				payload = map[string]any{
					"name":   "v99.0.0",
					"digest": digest,
					"images": []any{
						map[string]any{"os": "linux", "architecture": "amd64", "digest": "sha256:" + strings.Repeat("c", 64)},
					},
				}
			default:
				t.Fatalf("unexpected outbound url: %s", r.URL.String())
			}
			raw, _ := json.Marshal(payload)
			return &http.Response{
				StatusCode: 200,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(string(raw))),
				Request:    r,
			}, nil
		}),
	}
	updater := onlineupdate.New(store.DB, checker)
	updater.Root = t.TempDir()
	h := New(c, Dependencies{DB: store.DB, OnlineUpdater: updater})

	postUpdate := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/v1/system/online-update", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Requested-With", "media-tool")
		req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		return w
	}

	// 旧前端漏传 digest 时必然触发 409 untrusted_update
	wMissing := postUpdate(`{"password":"synthetic-password","version":"99.0.0","confirm":true}`)
	if wMissing.Code != 409 || !strings.Contains(wMissing.Body.String(), "untrusted_update") {
		t.Fatalf("expected 409 untrusted_update when digest omitted, got %d %s", wMissing.Code, wMissing.Body.String())
	}

	// 修复后前端携带真实 digest：必须通过 Release/Hub 校验，不再报 409 untrusted_update
	wValid := postUpdate(`{"password":"synthetic-password","version":"99.0.0","digest":"` + digest + `","confirm":true}`)
	if wValid.Code == 409 || strings.Contains(wValid.Body.String(), "untrusted_update") {
		t.Fatalf("expected digest payload to pass VerifyFresh without 409 untrusted_update, got %d %s", wValid.Code, wValid.Body.String())
	}
}

func TestS19STRMRepairRetryAcceptsDigestPayload(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, err := fixtures.Register(t, ctx, accounts.Repository{DB: store.DB}, "s19_admin", "synthetic-password", token); err != nil {
		t.Fatal(err)
	}

	failedJobID := jobs.UUID()
	batchID := jobs.UUID()
	digest := strings.Repeat("d", 64)
	if _, err := store.DB.Exec(ctx, `INSERT INTO jobs(id,kind,queue,state,payload,created_at,updated_at)VALUES($1,'library.strm.repair','library','failed',jsonb_build_object('batchId',$2::text),now(),now())`, failedJobID, batchID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO strm_repair_batches(id,state,digest,job_id,expires_at)VALUES($1,'running',$2,$3,now()+interval '1 hour')`, batchID, digest, failedJobID); err != nil {
		t.Fatal(err)
	}

	vault, err := secrets.New(strings.Repeat("9", 64))
	if err != nil {
		t.Fatal(err)
	}
	mgr := integrations.NewManager(integrations.Repository{DB: store.DB, Vault: vault}, c)
	defer mgr.Close()
	h := New(c, Dependencies{DB: store.DB, Integrations: mgr})
	postRetry := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/v1/strm/repairs/"+batchID+"/retry", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Requested-With", "media-tool")
		req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		return w
	}

	// 旧前端漏传 digest 时被拒绝
	wMissing := postRetry(`{"confirm":true}`)
	if wMissing.Code == 200 {
		t.Fatalf("expected non-200 when digest omitted, got %d %s", wMissing.Code, wMissing.Body.String())
	}

	// 修复后前端先取详情并携带真实 64 位 digest：返回 202 且新建 pending 恢复任务
	wValid := postRetry(`{"confirm":true,"digest":"` + digest + `"}`)
	if wValid.Code != 202 && wValid.Code != 200 {
		t.Fatalf("expected 200/202 when valid digest sent, got %d %s", wValid.Code, wValid.Body.String())
	}
	var newJobID, newJobState string
	if err := store.DB.QueryRow(ctx, `SELECT b.job_id::text, j.state FROM strm_repair_batches b JOIN jobs j ON j.id=b.job_id WHERE b.id=$1`, batchID).Scan(&newJobID, &newJobState); err != nil {
		t.Fatal(err)
	}
	if newJobID == "" || newJobID == failedJobID {
		t.Fatalf("expected new queued jobId, got %q (old=%q)", newJobID, failedJobID)
	}
	if newJobState != "pending" {
		t.Fatalf("expected retried repair job state=pending, got %q", newJobState)
	}
}

type s19FakeCloudServer struct {
	pb.UnimplementedCloudDriveFileSrvServer
	files map[string]*pb.CloudDriveFile
}

func (s s19FakeCloudServer) FindFileByPath(_ context.Context, req *pb.FindFileByPathRequest) (*pb.CloudDriveFile, error) {
	if f, ok := s.files[req.GetPath()]; ok {
		return f, nil
	}
	return nil, status.Error(codes.NotFound, "not found")
}

func (s19FakeCloudServer) GetUploadFileList(context.Context, *pb.GetUploadFileListRequest) (*pb.GetUploadFileListResult, error) {
	return &pb.GetUploadFileListResult{TotalCount: 0}, nil
}

func TestS19TransferReconcileRetryAdvancesState(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, err := fixtures.Register(t, ctx, accounts.Repository{DB: store.DB}, "s19_admin", "synthetic-password", token); err != nil {
		t.Fatal(err)
	}

	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	srv := grpc.NewServer()
	pb.RegisterCloudDriveFileSrvServer(srv, s19FakeCloudServer{})
	go srv.Serve(lis)
	defer srv.Stop()
	defer lis.Close()

	vault, err := secrets.New(strings.Repeat("9", 64))
	if err != nil {
		t.Fatal(err)
	}
	mgr := integrations.NewManager(integrations.Repository{DB: store.DB, Vault: vault}, c)
	defer mgr.Close()

	cloud, err := mgr.Repository.Save(ctx, "", integrations.Input{
		Kind:     "clouddrive2",
		Name:     "S19 Fake CD2",
		Enabled:  true,
		Settings: map[string]any{"endpoint": "http://" + lis.Addr().String(), "cloudRoot": "/115/S19"},
		Secrets:  map[string]string{"token": "s19-token"},
	})
	if err != nil {
		t.Fatal(err)
	}
	resID := jobs.UUID()
	dlID := jobs.UUID()
	dlFileID := jobs.UUID()
	trID := jobs.UUID()
	jobID := jobs.UUID()
	if _, err := store.DB.Exec(ctx, `INSERT INTO resources(id,account_id,torrent_id,title,download_hint_ciphertext)VALUES($1,$2,'s19','S19 Transfer',decode('00','hex'))`, resID, cloud.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO download_tasks(id,resource_id,integration_id,download_state,details)VALUES($1,$2,$3,'local_complete','{}'::jsonb)`, dlID, resID, cloud.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO download_files(id,task_id,file_index,relative_path,size_bytes,local_path,media_state)VALUES($1,$2,0,'S19.mkv',1234,'/tmp/S19.mkv','pending')`, dlFileID, dlID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO transfer_tasks(id,download_file_id,integration_id,destination,device_id,state)VALUES($1,$2,$3,'/115/S19/retry.mkv','s19dev','paused')`, trID, dlFileID, cloud.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO jobs(id,kind,queue,state,payload,idempotency_key)VALUES($1,'transfer.upload','transfer','failed',jsonb_build_object('transferId',$2::text),$3)`, jobID, trID, "transfer:"+trID); err != nil {
		t.Fatal(err)
	}

	h := New(c, Dependencies{DB: store.DB, Integrations: mgr})
	req := httptest.NewRequest("POST", "/api/v1/transfers/"+trID+"/control", strings.NewReader(`{"action":"reconcile","allowRestartIfAbsent":true}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Requested-With", "media-tool")
	req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatalf("expected 200 from transfer reconcile retry, got %d %s", w.Code, w.Body.String())
	}
	var nextState string
	if err := store.DB.QueryRow(ctx, `SELECT state FROM transfer_tasks WHERE id=$1`, trID).Scan(&nextState); err != nil {
		t.Fatal(err)
	}
	if nextState != "pending" {
		t.Fatalf("expected transfer_tasks.state=pending after reconcile retry, got %q", nextState)
	}
}

func TestS19OrganizeConfirmSeriesCandidateWithEpisodes(t *testing.T) {
	ctx, store := pluginHTTPFixture(t)
	c := cfg()
	c.STRMOutputDir = t.TempDir()
	c.STRMAllowedRoots = []string{"/115/S19"}
	token := legacyAdminCookie(c.SessionKey, time.Now().Add(time.Hour))
	if _, err := fixtures.Register(t, ctx, accounts.Repository{DB: store.DB}, "s19_admin", "synthetic-password", token); err != nil {
		t.Fatal(err)
	}

	cloudPath := "/115/S19/S19Show.S01E01E02.mkv"
	lis, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	srv := grpc.NewServer()
	pb.RegisterCloudDriveFileSrvServer(srv, s19FakeCloudServer{
		files: map[string]*pb.CloudDriveFile{
			cloudPath: {
				Id:           "s19-series-file-id",
				FullPathName: cloudPath,
				Name:         "S19Show.S01E01E02.mkv",
				Size:         18,
				FileType:     pb.CloudDriveFile_File,
				FileHashes:   map[uint32]string{},
			},
		},
	})
	go srv.Serve(lis)
	defer srv.Stop()
	defer lis.Close()

	vault, err := secrets.New(strings.Repeat("9", 64))
	if err != nil {
		t.Fatal(err)
	}
	mgr := integrations.NewManager(integrations.Repository{DB: store.DB, Vault: vault}, c)
	defer mgr.Close()
	mgr.OutboundHTTP = &http.Client{
		Transport: s19RoundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := `{"id":99,"name":"S19 Show","first_air_date":"2025-01-01","overview":"s19 overview"}`
			if strings.Contains(r.URL.Path, "/season/") {
				body = `{"season_number":1,"episodes":[{"id":991,"show_id":99,"season_number":1,"episode_number":1,"name":"Ep 1","overview":"p1","air_date":"2026-01-01","runtime":25},{"id":992,"show_id":99,"season_number":1,"episode_number":2,"name":"Ep 2","overview":"p2","air_date":"2026-01-02","runtime":25}]}`
			}
			return &http.Response{
				StatusCode: 200,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
				Request:    r,
			}, nil
		}),
	}

	cloud, err := mgr.Repository.Save(ctx, "", integrations.Input{
		Kind:     "clouddrive2",
		Name:     "S19 Series CD2",
		Enabled:  true,
		Settings: map[string]any{"endpoint": "http://" + lis.Addr().String(), "cloudRoot": "/115/S19"},
		Secrets:  map[string]string{"token": "s19-token"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.Repository.Save(ctx, "", integrations.Input{
		Kind:    "tmdb",
		Name:    "S19 TMDB",
		Enabled: true,
		Secrets: map[string]string{"token": "s19-tmdb-token"},
	}); err != nil {
		t.Fatal(err)
	}
	fileID := jobs.UUID()
	candID := jobs.UUID()
	if _, err := store.DB.Exec(ctx, `INSERT INTO storage_connections(id,name,provider)VALUES($1,'s19-cd2','clouddrive2')`, cloud.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO cloud_files(id,storage_id,provider_file_id,full_path,size_bytes)VALUES($1,$2,'s19-series-file-id',$3,18)`, fileID, cloud.ID, cloudPath); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB.Exec(ctx, `INSERT INTO library_candidates(id,file_id)VALUES($1,$2)`, candID, fileID); err != nil {
		t.Fatal(err)
	}

	h := New(c, Dependencies{DB: store.DB, Integrations: mgr})
	req := httptest.NewRequest("POST", "/api/v1/library/candidates/"+candID+"/confirm", strings.NewReader(`{"mediaType":"series","tmdbId":99,"season":1,"episodes":[1,2],"revision":1}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Requested-With", "media-tool")
	req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: token})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatalf("expected 200 from series candidate confirm, got %d %s", w.Code, w.Body.String())
	}
	var candState string
	var assetID string
	if err := store.DB.QueryRow(ctx, `SELECT state,coalesce(asset_id::text,'') FROM library_candidates WHERE id=$1`, candID).Scan(&candState, &assetID); err != nil {
		t.Fatal(err)
	}
	if candState != "confirmed" || assetID == "" {
		t.Fatalf("expected confirmed candidate with assetID, got state=%q assetID=%q", candState, assetID)
	}
	var episodesRaw string
	if err := store.DB.QueryRow(ctx, `SELECT episodes::text FROM media_asset_bindings WHERE asset_id=$1`, assetID).Scan(&episodesRaw); err != nil {
		t.Fatal(err)
	}
	var gotEpisodes []int
	if err := json.Unmarshal([]byte(episodesRaw), &gotEpisodes); err != nil {
		t.Fatal(err)
	}
	if len(gotEpisodes) != 2 || gotEpisodes[0] != 1 || gotEpisodes[1] != 2 {
		t.Fatalf("expected media_asset_bindings.episodes=[1,2], got %v (raw=%s)", gotEpisodes, episodesRaw)
	}
	var strmCount int
	if err := store.DB.QueryRow(ctx, `SELECT count(*) FROM strm_entries WHERE asset_id=$1`, assetID).Scan(&strmCount); err != nil {
		t.Fatal(err)
	}
	if strmCount < 1 {
		t.Fatalf("expected at least 1 STRM entry for episodes [1,2], got %d", strmCount)
	}
}
