package acquisition

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"google.golang.org/grpc"
	pb "media-tool/internal/adapters/clouddrive2/proto"
	"media-tool/internal/modules/integrations"
	"media-tool/internal/modules/jobs"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestVerifiedUploadCleanupDeletesOnlyItsOwnedFixture(t *testing.T) {
	f := newSourceFixture(t)
	ctx := f.ctx
	local := t.TempDir()
	name := "Owned.Movie.2026.mkv"
	data := []byte("owned-cleanup-fixture")
	h := sha1.Sum(data)
	sha := hex.EncodeToString(h[:])
	os.WriteFile(filepath.Join(local, name), data, 0600)
	os.WriteFile(filepath.Join(local, "unrelated.txt"), []byte("preserve"), 0600)
	var qbMu sync.Mutex
	present := true
	deletes := 0
	qb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		qbMu.Lock()
		defer qbMu.Unlock()
		switch r.URL.Path {
		case "/api/v2/torrents/info":
			if !present {
				fmt.Fprint(w, "[]")
				return
			}
			json.NewEncoder(w).Encode([]map[string]any{{"hash": f.hash, "state": "stalledUP", "progress": 1, "save_path": "/downloads", "amount_left": 0, "completion_on": 1, "tags": f.taskID}})
		case "/api/v2/torrents/files":
			json.NewEncoder(w).Encode([]map[string]any{{"index": 0, "name": name, "size": len(data), "progress": 1, "priority": 1}})
		case "/api/v2/torrents/delete":
			r.ParseForm()
			if r.Form.Get("deleteFiles") != "true" || r.Form.Get("hashes") != f.hash {
				t.Error("unsafe deletion arguments")
			}
			deletes++
			os.Remove(filepath.Join(local, name))
			present = false
		default:
			w.WriteHeader(404)
		}
	}))
	defer qb.Close()
	qbRecord, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{Kind: "qbittorrent", Name: "Owned cleanup", Enabled: true, Settings: map[string]any{"endpoint": qb.URL, "downloadPath": "/downloads", "localPath": local}, Secrets: map[string]string{"username": "fixture", "password": "fixture"}})
	if err != nil {
		t.Fatal(err)
	}
	cloudPath := "/115/Owned/Owned.mkv"
	cloud := &pipelineCloud{files: map[string]*pb.CloudDriveFile{cloudPath: {Id: "cloud-owned", FullPathName: cloudPath, Name: "Owned.mkv", Size: int64(len(data)), FileType: pb.CloudDriveFile_File, FileHashes: map[uint32]string{2: sha}}}}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := grpc.NewServer()
	pb.RegisterCloudDriveFileSrvServer(server, cloud)
	go server.Serve(listener)
	defer server.Stop()
	defer listener.Close()
	c, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{Kind: "clouddrive2", Name: "Owned cloud", Enabled: true, Settings: map[string]any{"endpoint": "http://" + listener.Addr().String(), "cloudRoot": "/115/Owned"}, Secrets: map[string]string{"token": "fixture"}})
	if err != nil {
		t.Fatal(err)
	}
	file, media, transfer := jobs.UUID(), jobs.UUID(), jobs.UUID()
	raw := map[string]any{"endpoint": qb.URL, "downloadPath": "/downloads", "localPath": local, "category": "media-tool", "media": map[string]any{"id": 1, "title": "Owned Movie", "mediaType": "movie", "year": "2026"}}
	details, _ := json.Marshal(raw)
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{`UPDATE download_tasks SET integration_id=$2,info_hash=$3,details=$4,download_state='imported'WHERE id=$1`, []any{f.taskID, qbRecord.ID, f.hash, details}},
		{`UPDATE resources SET public_metadata=public_metadata||'{"hr":false}'WHERE id=$1`, []any{f.resourceID}},
		{`INSERT INTO storage_connections(id,name,provider)VALUES($1,'Owned','clouddrive2')`, []any{c.ID}},
		{`INSERT INTO download_files(id,task_id,file_index,relative_path,size_bytes,local_path,media_state)VALUES($1,$2,0,$3,$4,$5,'imported')`, []any{file, f.taskID, name, len(data), filepath.Join(local, name)}},
		{`INSERT INTO transfer_tasks(id,download_file_id,integration_id,destination,device_id,source_sha1,state)VALUES($1,$2,$3,$4,'fixture',$5,'imported')`, []any{transfer, file, c.ID, cloudPath, sha}},
		{`INSERT INTO cloud_files(id,storage_id,provider_file_id,full_path,size_bytes)VALUES($1,$2,'cloud-owned',$3,$4)`, []any{file, c.ID, cloudPath, len(data)}},
		{`INSERT INTO media_assets(id,cloud_file_id)VALUES($1,$1)`, []any{file}},
		{`INSERT INTO media_items(id,media_type,tmdb_id,title,metadata)VALUES($1,'movie',1,'Owned Movie','{}')`, []any{media}},
		{`INSERT INTO media_asset_bindings(asset_id,media_id,download_file_id)VALUES($1,$2,$1)`, []any{file, media}},
	} {
		if _, err = f.engine.DB.Exec(ctx, q.sql, q.args...); err != nil {
			t.Fatal(err)
		}
	}
	if err = f.engine.ApproveCleanup(ctx, f.taskID, true, true); err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
	if err = f.engine.Cleanup(ctx, jobs.Job{Payload: payload}); err != nil {
		t.Fatal(err)
	}
	qbMu.Lock()
	count := deletes
	qbMu.Unlock()
	if count != 1 {
		t.Fatal(count)
	}
	if _, err = os.Stat(filepath.Join(local, name)); !os.IsNotExist(err) {
		t.Fatal("owned media remained", err)
	}
	if got, _ := os.ReadFile(filepath.Join(local, "unrelated.txt")); string(got) != "preserve" {
		t.Fatal("unrelated file deleted")
	}
	var state string
	f.engine.DB.QueryRow(ctx, `SELECT state FROM download_cleanup_requests WHERE task_id=$1`, f.taskID).Scan(&state)
	if state != "succeeded" {
		t.Fatal(state)
	}
	if err = f.engine.Cleanup(context.Background(), jobs.Job{Payload: payload}); err != nil {
		t.Fatal("deleted twice", err, deletes)
	}
	var cloudCount int
	f.engine.DB.QueryRow(ctx, `SELECT count(*)FROM cloud_files WHERE id=$1`, file).Scan(&cloudCount)
	var facts int
	if err = f.engine.DB.QueryRow(ctx, `SELECT count(*) FROM outbox_events WHERE event_type IN('download.files.deleted','download.task.deleted') AND payload->>'taskId'=$1`, f.taskID).Scan(&facts); err != nil || facts != 2 {
		t.Fatal("verified deletion facts missing/duplicate", facts, err)
	}
	if cloudCount != 1 || !strings.EqualFold(cloud.files[cloudPath].FileHashes[2], sha) {
		t.Fatal("cloud source changed")
	}
}

func TestCleanupMissingLocalFilesScenarios(t *testing.T) {
	setupScenario := func(t *testing.T, filesSpec []struct {
		name         string
		data         []byte
		writeLocal   bool
		danglingLink bool
		cloudValid   bool
	}, missingRoot bool, addSharedTask bool) (*sourceFixture, string, *int, *string, *pipelineCloud, []string) {
		t.Helper()
		f := newSourceFixture(t)
		ctx := f.ctx
		local := t.TempDir()
		if missingRoot {
			local = filepath.Join(local, "nonexistent-root")
		}
		qbFiles := []map[string]any{}
		cloudMap := map[string]*pb.CloudDriveFile{}
		cloudPaths := []string{}
		for idx, spec := range filesSpec {
			h := sha1.Sum(spec.data)
			sha := hex.EncodeToString(h[:])
			if !missingRoot {
				full := filepath.Join(local, spec.name)
				if spec.writeLocal {
					if err := os.WriteFile(full, spec.data, 0600); err != nil {
						t.Fatal(err)
					}
				} else if spec.danglingLink {
					if err := os.Symlink(filepath.Join(local, "missing-target.mkv"), full); err != nil {
						t.Fatal(err)
					}
				}
			}
			qbFiles = append(qbFiles, map[string]any{"index": idx, "name": spec.name, "size": len(spec.data), "progress": 1, "priority": 1})
			cp := fmt.Sprintf("/115/Owned/file-%d.mkv", idx)
			cloudPaths = append(cloudPaths, cp)
			if spec.cloudValid {
				cloudMap[cp] = &pb.CloudDriveFile{
					Id: fmt.Sprintf("cloud-owned-%d", idx), FullPathName: cp, Name: fmt.Sprintf("file-%d.mkv", idx),
					Size: int64(len(spec.data)), FileType: pb.CloudDriveFile_File, FileHashes: map[uint32]string{2: sha},
				}
			}
		}

		var qbMu sync.Mutex
		present := true
		deletes := 0
		lastDeleteFiles := ""
		qb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			qbMu.Lock()
			defer qbMu.Unlock()
			switch r.URL.Path {
			case "/api/v2/torrents/info":
				if !present {
					fmt.Fprint(w, "[]")
					return
				}
				json.NewEncoder(w).Encode([]map[string]any{{"hash": f.hash, "state": "stalledUP", "progress": 1, "save_path": "/downloads", "amount_left": 0, "completion_on": 1, "tags": f.taskID}})
			case "/api/v2/torrents/files":
				json.NewEncoder(w).Encode(qbFiles)
			case "/api/v2/torrents/delete":
				r.ParseForm()
				lastDeleteFiles = r.Form.Get("deleteFiles")
				deletes++
				if lastDeleteFiles == "true" && !missingRoot {
					for _, spec := range filesSpec {
						_ = os.Remove(filepath.Join(local, spec.name))
					}
				}
				present = false
			default:
				w.WriteHeader(404)
			}
		}))
		t.Cleanup(qb.Close)

		qbRecord, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{
			Kind: "qbittorrent", Name: "S14 cleanup", Enabled: true,
			Settings: map[string]any{"endpoint": qb.URL, "downloadPath": "/downloads", "localPath": local},
			Secrets:  map[string]string{"username": "fixture", "password": "fixture"},
		})
		if err != nil {
			t.Fatal(err)
		}
		cloud := &pipelineCloud{files: cloudMap}
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		server := grpc.NewServer()
		pb.RegisterCloudDriveFileSrvServer(server, cloud)
		go server.Serve(listener)
		t.Cleanup(func() { server.Stop(); listener.Close() })

		c, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{
			Kind: "clouddrive2", Name: "S14 cloud", Enabled: true,
			Settings: map[string]any{"endpoint": "http://" + listener.Addr().String(), "cloudRoot": "/115/Owned"},
			Secrets:  map[string]string{"token": "fixture"},
		})
		if err != nil {
			t.Fatal(err)
		}

		raw := map[string]any{"endpoint": qb.URL, "downloadPath": "/downloads", "localPath": local, "category": "media-tool", "media": map[string]any{"id": 1, "title": "S14 Movie", "mediaType": "movie", "year": "2026"}}
		details, _ := json.Marshal(raw)
		if _, err = f.engine.DB.Exec(ctx, `UPDATE download_tasks SET integration_id=$2,info_hash=$3,details=$4,download_state='imported'WHERE id=$1`, f.taskID, qbRecord.ID, f.hash, details); err != nil {
			t.Fatal(err)
		}
		if _, err = f.engine.DB.Exec(ctx, `UPDATE resources SET public_metadata=public_metadata||'{"hr":false}'WHERE id=$1`, f.resourceID); err != nil {
			t.Fatal(err)
		}
		if _, err = f.engine.DB.Exec(ctx, `INSERT INTO storage_connections(id,name,provider)VALUES($1,'S14','clouddrive2')`, c.ID); err != nil {
			t.Fatal(err)
		}
		media := jobs.UUID()
		if _, err = f.engine.DB.Exec(ctx, `INSERT INTO media_items(id,media_type,tmdb_id,title,metadata)VALUES($1,'movie',1,'S14 Movie','{}')`, media); err != nil {
			t.Fatal(err)
		}
		for idx, spec := range filesSpec {
			h := sha1.Sum(spec.data)
			sha := hex.EncodeToString(h[:])
			fileID, transferID := jobs.UUID(), jobs.UUID()
			cp := cloudPaths[idx]
			for _, q := range []struct {
				sql  string
				args []any
			}{
				{`INSERT INTO download_files(id,task_id,file_index,relative_path,size_bytes,local_path,media_state)VALUES($1,$2,$3,$4,$5,$6,'imported')`, []any{fileID, f.taskID, idx, spec.name, len(spec.data), filepath.Join(local, spec.name)}},
				{`INSERT INTO transfer_tasks(id,download_file_id,integration_id,destination,device_id,source_sha1,state)VALUES($1,$2,$3,$4,'fixture',$5,'imported')`, []any{transferID, fileID, c.ID, cp, sha}},
				{`INSERT INTO cloud_files(id,storage_id,provider_file_id,full_path,size_bytes)VALUES($1,$2,$3,$4,$5)`, []any{fileID, c.ID, fmt.Sprintf("cloud-owned-%d", idx), cp, len(spec.data)}},
				{`INSERT INTO media_assets(id,cloud_file_id)VALUES($1,$1)`, []any{fileID}},
				{`INSERT INTO media_asset_bindings(asset_id,media_id,download_file_id)VALUES($1,$2,$1)`, []any{fileID, media}},
			} {
				if _, err = f.engine.DB.Exec(ctx, q.sql, q.args...); err != nil {
					t.Fatal(err)
				}
			}
		}
		if addSharedTask {
			otherID := jobs.UUID()
			if _, err = f.engine.DB.Exec(ctx, `INSERT INTO download_tasks(id,integration_id,info_hash,download_state,details)VALUES($1,$2,$3,'imported','{}')`, otherID, qbRecord.ID, f.hash); err != nil {
				t.Fatal(err)
			}
		}
		if err = f.engine.ApproveCleanup(ctx, f.taskID, true, true); err != nil {
			t.Fatal(err)
		}
		return f, local, &deletes, &lastDeleteFiles, cloud, cloudPaths
	}

	t.Run("all_missing_removes_qb_task_without_deleting_files", func(t *testing.T) {
		f, _, deletes, deleteFilesFlag, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{{name: "Gone.2026.mkv", data: []byte("all-missing-data"), writeLocal: false, cloudValid: true}}, false, false)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		if err := f.engine.Cleanup(f.ctx, jobs.Job{Payload: payload}); err != nil {
			t.Fatalf("expected cleanup to succeed when local file missing, got %v", err)
		}
		if *deletes != 1 || *deleteFilesFlag != "false" {
			t.Fatalf("expected 1 qB remove with deleteFiles=false, got deletes=%d deleteFiles=%q", *deletes, *deleteFilesFlag)
		}
		var state, msg string
		if err := f.engine.DB.QueryRow(f.ctx, `SELECT state,message FROM download_cleanup_requests WHERE task_id=$1`, f.taskID).Scan(&state, &msg); err != nil {
			t.Fatal(err)
		}
		if state != "succeeded" || !strings.Contains(msg, "本地源文件已不存在，已视为清理，仅移除下载器任务") {
			t.Fatalf("unexpected cleanup result: state=%q msg=%q", state, msg)
		}
	})

	t.Run("missing_root_dir_removes_qb_task_without_deleting_files", func(t *testing.T) {
		f, _, deletes, deleteFilesFlag, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{{name: "RootGone.2026.mkv", data: []byte("root-missing"), writeLocal: false, cloudValid: true}}, true, false)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		if err := f.engine.Cleanup(f.ctx, jobs.Job{Payload: payload}); err != nil {
			t.Fatalf("expected cleanup to succeed when local root missing, got %v", err)
		}
		if *deletes != 1 || *deleteFilesFlag != "false" {
			t.Fatalf("expected deleteFiles=false when root missing, got deletes=%d deleteFiles=%q", *deletes, *deleteFilesFlag)
		}
	})

	t.Run("partial_missing_verifies_and_deletes_present_file", func(t *testing.T) {
		f, local, deletes, deleteFilesFlag, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{
			{name: "Part1.Missing.mkv", data: []byte("part-1-missing"), writeLocal: false, cloudValid: true},
			{name: "Part2.Present.mkv", data: []byte("part-2-present"), writeLocal: true, cloudValid: true},
		}, false, false)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		if err := f.engine.Cleanup(f.ctx, jobs.Job{Payload: payload}); err != nil {
			t.Fatalf("expected partial-missing cleanup to succeed, got %v", err)
		}
		if *deletes != 1 || *deleteFilesFlag != "true" {
			t.Fatalf("expected deleteFiles=true when part of files exist, got deletes=%d deleteFiles=%q", *deletes, *deleteFilesFlag)
		}
		if _, err := os.Stat(filepath.Join(local, "Part2.Present.mkv")); !os.IsNotExist(err) {
			t.Fatalf("present file should be deleted, got %v", err)
		}
	})

	t.Run("cloud_verify_failed_with_local_missing_still_blocked", func(t *testing.T) {
		f, _, deletes, _, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{{name: "CloudBroken.mkv", data: []byte("cloud-broken"), writeLocal: false, cloudValid: false}}, false, false)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		if err := f.engine.Cleanup(f.ctx, jobs.Job{Payload: payload}); err == nil {
			t.Fatal("expected cleanup to block when cloud verification fails even if local file is missing")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called when cloud verification fails, got deletes=%d", *deletes)
		}
	})

	t.Run("shared_torrent_with_local_missing_still_blocked", func(t *testing.T) {
		f, _, deletes, _, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{{name: "Shared.mkv", data: []byte("shared-hash"), writeLocal: false, cloudValid: true}}, false, true)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		if err := f.engine.Cleanup(f.ctx, jobs.Job{Payload: payload}); err == nil {
			t.Fatal("expected cleanup to block when another task shares info_hash")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called for shared torrent, got deletes=%d", *deletes)
		}
	})

	t.Run("dangling_symlink_still_blocked", func(t *testing.T) {
		f, _, deletes, _, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{{name: "Dangling.mkv", data: []byte("dangling"), writeLocal: false, danglingLink: true, cloudValid: true}}, false, false)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		if err := f.engine.Cleanup(f.ctx, jobs.Job{Payload: payload}); err == nil {
			t.Fatal("expected cleanup to block on dangling symlink")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called on dangling symlink, got deletes=%d", *deletes)
		}
	})

	t.Run("schedule_cleanup_requeues_prior_unknown_job_after_blocked_retry", func(t *testing.T) {
		f, _, _, _, _, _ := setupScenario(t, []struct {
			name         string
			data         []byte
			writeLocal   bool
			danglingLink bool
			cloudValid   bool
		}{{name: "RetryUnknown.mkv", data: []byte("retry-unknown"), writeLocal: false, cloudValid: true}}, false, false)

		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		key := "download.cleanup:" + f.taskID
		if _, err := f.engine.DB.Exec(f.ctx, `INSERT INTO jobs(id,kind,queue,payload,idempotency_key,state,attempts,last_error)VALUES($1,'download.cleanup','default',$2,$3,'unknown',1,'prior blocked')`, jobs.UUID(), payload, key); err != nil {
			t.Fatal(err)
		}
		if _, err := f.engine.DB.Exec(f.ctx, `UPDATE download_cleanup_requests SET state='blocked',message='prior blocked' WHERE task_id=$1`, f.taskID); err != nil {
			t.Fatal(err)
		}
		if err := f.engine.ApproveCleanup(f.ctx, f.taskID, true, true); err != nil {
			t.Fatal(err)
		}
		if err := f.engine.ScheduleCleanup(f.ctx); err != nil {
			t.Fatal(err)
		}
		var jobState string
		if err := f.engine.DB.QueryRow(f.ctx, `SELECT state FROM jobs WHERE idempotency_key=$1`, key).Scan(&jobState); err != nil {
			t.Fatal(err)
		}
		if jobState != "pending" {
			t.Fatalf("expected ScheduleCleanup to re-queue prior unknown job to pending, got %q", jobState)
		}
	})
}

func TestCleanupMissingFilesGateScenarios(t *testing.T) {
	type fileSpec struct {
		name       string
		data       []byte
		writeLocal bool
	}
	type qbSpec struct {
		state        string
		progress     float64
		amountLeft   int64
		completionOn int64
		savePath     string
		tagsOverride string
	}
	runScenario := func(t *testing.T, filesSpec []fileSpec, qbCfg qbSpec) (*sourceFixture, *int, *string, error) {
		t.Helper()
		f := newSourceFixture(t)
		ctx := f.ctx
		local := t.TempDir()
		qbFiles := []map[string]any{}
		cloudMap := map[string]*pb.CloudDriveFile{}
		cloudPaths := []string{}
		for idx, spec := range filesSpec {
			h := sha1.Sum(spec.data)
			sha := hex.EncodeToString(h[:])
			if spec.writeLocal {
				if err := os.WriteFile(filepath.Join(local, spec.name), spec.data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			qbFiles = append(qbFiles, map[string]any{"index": idx, "name": spec.name, "size": len(spec.data), "progress": qbCfg.progress, "priority": 1})
			cp := fmt.Sprintf("/115/Owned/s15-file-%d.mkv", idx)
			cloudPaths = append(cloudPaths, cp)
			cloudMap[cp] = &pb.CloudDriveFile{
				Id: fmt.Sprintf("cloud-s15-%d", idx), FullPathName: cp, Name: fmt.Sprintf("s15-file-%d.mkv", idx),
				Size: int64(len(spec.data)), FileType: pb.CloudDriveFile_File, FileHashes: map[uint32]string{2: sha},
			}
		}

		var qbMu sync.Mutex
		present := true
		deletes := 0
		lastDeleteFiles := ""
		tags := f.taskID
		if qbCfg.tagsOverride != "" {
			tags = qbCfg.tagsOverride
		}
		savePath := "/downloads"
		if qbCfg.savePath != "" {
			savePath = qbCfg.savePath
		}
		qb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			qbMu.Lock()
			defer qbMu.Unlock()
			switch r.URL.Path {
			case "/api/v2/torrents/info":
				if !present {
					fmt.Fprint(w, "[]")
					return
				}
				json.NewEncoder(w).Encode([]map[string]any{{
					"hash":          f.hash,
					"state":         qbCfg.state,
					"progress":      qbCfg.progress,
					"save_path":     savePath,
					"amount_left":   qbCfg.amountLeft,
					"completion_on": qbCfg.completionOn,
					"tags":          tags,
				}})
			case "/api/v2/torrents/files":
				json.NewEncoder(w).Encode(qbFiles)
			case "/api/v2/torrents/delete":
				r.ParseForm()
				lastDeleteFiles = r.Form.Get("deleteFiles")
				deletes++
				present = false
			default:
				w.WriteHeader(404)
			}
		}))
		t.Cleanup(qb.Close)

		qbRecord, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{
			Kind: "qbittorrent", Name: "S15 cleanup", Enabled: true,
			Settings: map[string]any{"endpoint": qb.URL, "downloadPath": "/downloads", "localPath": local},
			Secrets:  map[string]string{"username": "fixture", "password": "fixture"},
		})
		if err != nil {
			t.Fatal(err)
		}
		cloud := &pipelineCloud{files: cloudMap}
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		server := grpc.NewServer()
		pb.RegisterCloudDriveFileSrvServer(server, cloud)
		go server.Serve(listener)
		t.Cleanup(func() { server.Stop(); listener.Close() })

		c, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{
			Kind: "clouddrive2", Name: "S15 cloud", Enabled: true,
			Settings: map[string]any{"endpoint": "http://" + listener.Addr().String(), "cloudRoot": "/115/Owned"},
			Secrets:  map[string]string{"token": "fixture"},
		})
		if err != nil {
			t.Fatal(err)
		}

		raw := map[string]any{"endpoint": qb.URL, "downloadPath": "/downloads", "localPath": local, "category": "media-tool", "media": map[string]any{"id": 1, "title": "S15 Movie", "mediaType": "movie", "year": "2026"}}
		details, _ := json.Marshal(raw)
		if _, err = f.engine.DB.Exec(ctx, `UPDATE download_tasks SET integration_id=$2,info_hash=$3,details=$4,download_state='imported'WHERE id=$1`, f.taskID, qbRecord.ID, f.hash, details); err != nil {
			t.Fatal(err)
		}
		if _, err = f.engine.DB.Exec(ctx, `UPDATE resources SET public_metadata=public_metadata||'{"hr":false}'WHERE id=$1`, f.resourceID); err != nil {
			t.Fatal(err)
		}
		if _, err = f.engine.DB.Exec(ctx, `INSERT INTO storage_connections(id,name,provider)VALUES($1,'S15','clouddrive2')`, c.ID); err != nil {
			t.Fatal(err)
		}
		media := jobs.UUID()
		if _, err = f.engine.DB.Exec(ctx, `INSERT INTO media_items(id,media_type,tmdb_id,title,metadata)VALUES($1,'movie',1,'S15 Movie','{}')`, media); err != nil {
			t.Fatal(err)
		}
		for idx, spec := range filesSpec {
			h := sha1.Sum(spec.data)
			sha := hex.EncodeToString(h[:])
			fileID, transferID := jobs.UUID(), jobs.UUID()
			cp := cloudPaths[idx]
			for _, q := range []struct {
				sql  string
				args []any
			}{
				{`INSERT INTO download_files(id,task_id,file_index,relative_path,size_bytes,local_path,media_state)VALUES($1,$2,$3,$4,$5,$6,'imported')`, []any{fileID, f.taskID, idx, spec.name, len(spec.data), filepath.Join(local, spec.name)}},
				{`INSERT INTO transfer_tasks(id,download_file_id,integration_id,destination,device_id,source_sha1,state)VALUES($1,$2,$3,$4,'fixture',$5,'imported')`, []any{transferID, fileID, c.ID, cp, sha}},
				{`INSERT INTO cloud_files(id,storage_id,provider_file_id,full_path,size_bytes)VALUES($1,$2,$3,$4,$5)`, []any{fileID, c.ID, fmt.Sprintf("cloud-s15-%d", idx), cp, len(spec.data)}},
				{`INSERT INTO media_assets(id,cloud_file_id)VALUES($1,$1)`, []any{fileID}},
				{`INSERT INTO media_asset_bindings(asset_id,media_id,download_file_id)VALUES($1,$2,$1)`, []any{fileID, media}},
			} {
				if _, err = f.engine.DB.Exec(ctx, q.sql, q.args...); err != nil {
					t.Fatal(err)
				}
			}
		}
		if err = f.engine.ApproveCleanup(ctx, f.taskID, true, true); err != nil {
			t.Fatal(err)
		}
		payload, _ := json.Marshal(map[string]string{"taskId": f.taskID})
		cleanupErr := f.engine.Cleanup(ctx, jobs.Job{Payload: payload})
		return f, &deletes, &lastDeleteFiles, cleanupErr
	}

	t.Run("all_missing_with_qb_missingFiles_succeeds_without_deleting_files", func(t *testing.T) {
		f, deletes, deleteFiles, err := runScenario(t,
			[]fileSpec{{name: "MissingFiles.2026.mkv", data: []byte("s15-missingfiles"), writeLocal: false}},
			qbSpec{state: "missingFiles", progress: 0, amountLeft: 16, completionOn: 0},
		)
		if err != nil {
			t.Fatalf("expected cleanup to succeed for all-missing + missingFiles, got %v", err)
		}
		if *deletes != 1 || *deleteFiles != "false" {
			t.Fatalf("expected 1 delete with deleteFiles=false, got deletes=%d deleteFiles=%q", *deletes, *deleteFiles)
		}
		var state, msg string
		if err := f.engine.DB.QueryRow(f.ctx, `SELECT state,message FROM download_cleanup_requests WHERE task_id=$1`, f.taskID).Scan(&state, &msg); err != nil {
			t.Fatal(err)
		}
		if state != "succeeded" || !strings.Contains(msg, "本地源文件已不存在，已视为清理，仅移除下载器任务") {
			t.Fatalf("unexpected cleanup result: state=%q msg=%q", state, msg)
		}
	})

	t.Run("all_missing_with_qb_downloading_incomplete_blocked", func(t *testing.T) {
		_, deletes, _, err := runScenario(t,
			[]fileSpec{{name: "Downloading.2026.mkv", data: []byte("s15-downloading"), writeLocal: false}},
			qbSpec{state: "downloading", progress: 0.5, amountLeft: 8, completionOn: 0},
		)
		if err == nil {
			t.Fatal("expected cleanup to block when qB state is downloading (not missingFiles)")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called when incomplete non-missingFiles, got deletes=%d", *deletes)
		}
	})

	t.Run("partial_missing_with_qb_missingFiles_blocked", func(t *testing.T) {
		_, deletes, _, err := runScenario(t,
			[]fileSpec{
				{name: "Part1.Missing.mkv", data: []byte("s15-part1"), writeLocal: false},
				{name: "Part2.Present.mkv", data: []byte("s15-part2"), writeLocal: true},
			},
			qbSpec{state: "missingFiles", progress: 0, amountLeft: 18, completionOn: 0},
		)
		if err == nil {
			t.Fatal("expected cleanup to block when only part of local files are missing under missingFiles")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called for partial-missing + missingFiles, got deletes=%d", *deletes)
		}
	})

	t.Run("all_missing_with_qb_missingFiles_and_wrong_save_path_blocked", func(t *testing.T) {
		_, deletes, _, err := runScenario(t,
			[]fileSpec{{name: "WrongSavePath.mkv", data: []byte("s15-savepath"), writeLocal: false}},
			qbSpec{state: "missingFiles", progress: 0, amountLeft: 12, completionOn: 0, savePath: "/other-downloads"},
		)
		if err == nil {
			t.Fatal("expected cleanup to block when save_path mismatches")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called when save_path mismatches, got deletes=%d", *deletes)
		}
	})

	t.Run("all_missing_with_qb_missingFiles_and_unowned_tag_blocked", func(t *testing.T) {
		_, deletes, _, err := runScenario(t,
			[]fileSpec{{name: "UnownedTag.mkv", data: []byte("s15-tag"), writeLocal: false}},
			qbSpec{state: "missingFiles", progress: 0, amountLeft: 7, completionOn: 0, tagsOverride: "unrelated-task-tag"},
		)
		if err == nil {
			t.Fatal("expected cleanup to block when task tag is not owned")
		}
		if *deletes != 0 {
			t.Fatalf("qB must not be called when tag is not owned, got deletes=%d", *deletes)
		}
	})
}
