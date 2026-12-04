package acquisition

import (
	"crypto/sha1"
	"encoding/hex"
	"net"
	"testing"

	"google.golang.org/grpc"
	pb "media-tool/internal/adapters/clouddrive2/proto"
	"media-tool/internal/modules/storage"
	"media-tool/internal/modules/integrations"
	"media-tool/internal/modules/jobs"
)

func TestReconcileVerifiedTransfersIntegration(t *testing.T) {
	f := newSourceFixture(t)
	ctx := f.ctx
	data := []byte("verified-reconcile-fixture")
	sum := sha1.Sum(data)
	sha := hex.EncodeToString(sum[:])

	cloudPathOK := "/115/Reconcile/OK.mkv"
	cloudPathBad := "/115/Reconcile/BadSize.mkv"
	cloudPathNoSTRM := "/115/Reconcile/NoSTRM.mkv"
	cloud := &pipelineCloud{
		files: map[string]*pb.CloudDriveFile{
			cloudPathOK:     {Id: "cloud-ok", FullPathName: cloudPathOK, Name: "OK.mkv", Size: int64(len(data)), FileType: pb.CloudDriveFile_File, FileHashes: map[uint32]string{2: sha}},
			cloudPathBad:    {Id: "cloud-bad", FullPathName: cloudPathBad, Name: "BadSize.mkv", Size: int64(len(data) + 10), FileType: pb.CloudDriveFile_File, FileHashes: map[uint32]string{2: sha}},
			cloudPathNoSTRM: {Id: "cloud-nostrm", FullPathName: cloudPathNoSTRM, Name: "NoSTRM.mkv", Size: int64(len(data)), FileType: pb.CloudDriveFile_File, FileHashes: map[uint32]string{2: sha}},
		},
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := grpc.NewServer()
	pb.RegisterCloudDriveFileSrvServer(server, cloud)
	go server.Serve(listener)
	defer server.Stop()
	defer listener.Close()

	c, err := f.engine.Connections.Repository.Save(ctx, "", integrations.Input{
		Kind:     "clouddrive2",
		Name:     "Reconcile cloud",
		Enabled:  true,
		Settings: map[string]any{"endpoint": "http://" + listener.Addr().String(), "cloudRoot": "/115/Reconcile"},
		Secrets:  map[string]string{"token": "fixture"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.engine.DB.Exec(ctx, `INSERT INTO storage_connections(id,name,provider)VALUES($1,'Reconcile','clouddrive2')`, c.ID); err != nil {
		t.Fatal(err)
	}

	seedCase := func(fileIndex int, rel, cloudPath, pid string, withSTRM bool) (string, string) {
		fileID, mediaID, transferID := jobs.UUID(), jobs.UUID(), jobs.UUID()
		stmts := []struct {
			sql  string
			args []any
		}{
			{`INSERT INTO download_files(id,task_id,file_index,relative_path,size_bytes,local_path,media_state)VALUES($1,$2,$3,$4,$5,$6,'imported')`, []any{fileID, f.taskID, fileIndex, rel, len(data), "/tmp/" + rel}},
			{`INSERT INTO transfer_tasks(id,download_file_id,integration_id,destination,device_id,source_sha1,state)VALUES($1,$2,$3,$4,'fixture',$5,'verified')`, []any{transferID, fileID, c.ID, cloudPath, sha}},
			{`INSERT INTO cloud_files(id,storage_id,provider_file_id,full_path,size_bytes,state)VALUES($1,$2,$3,$4,$5,'present')`, []any{fileID, c.ID, pid, cloudPath, len(data)}},
			{`INSERT INTO media_assets(id,cloud_file_id)VALUES($1,$1)`, []any{fileID}},
			{`INSERT INTO media_items(id,media_type,tmdb_id,title,metadata)VALUES($1,'movie',$2,$3,'{}')`, []any{mediaID, 9000 + fileIndex, rel}},
			{`INSERT INTO media_asset_bindings(asset_id,media_id,download_file_id)VALUES($1,$2,$1)`, []any{fileID, mediaID}},
		}
		if withSTRM {
			stmts = append(stmts, struct {
				sql  string
				args []any
			}{`INSERT INTO strm_entries(id,asset_id,output_path,key_reference)VALUES($1,$2,$3,'grant:fixture')`, []any{jobs.UUID(), fileID, "/strm/" + rel + ".strm"}})
		}
		for _, s := range stmts {
			if _, e := f.engine.DB.Exec(ctx, s.sql, s.args...); e != nil {
				t.Fatalf("seed %s: %v", rel, e)
			}
		}
		return transferID, fileID
	}

	// 1) Complete evidence -> must advance to imported
	trOK, _ := seedCase(0, "OK.mkv", cloudPathOK, "cloud-ok", true)
	// 2) Live cloud size mismatch -> must NOT advance
	trBadSize, _ := seedCase(1, "BadSize.mkv", cloudPathBad, "cloud-bad", true)
	// 3) Missing STRM entry -> must NOT advance
	trNoSTRM, _ := seedCase(2, "NoSTRM.mkv", cloudPathNoSTRM, "cloud-nostrm", false)

	if err = f.engine.ReconcileVerifiedTransfers(ctx); err != nil {
		t.Fatalf("ReconcileVerifiedTransfers failed: %v", err)
	}

	checkState := func(id, want string) {
		var got string
		if e := f.engine.DB.QueryRow(ctx, `SELECT state FROM transfer_tasks WHERE id=$1`, id).Scan(&got); e != nil {
			t.Fatalf("query state %s: %v", id, e)
		}
		if got != want {
			t.Fatalf("transfer %s state = %q, want %q", id, got, want)
		}
	}
	checkState(trOK, "imported")
	checkState(trBadSize, "verified")
	checkState(trNoSTRM, "verified")

	// 4) markVerifiedRecord on an already-imported transfer must NEVER regress state back to verified
	if err = f.engine.markVerifiedRecord(ctx, trOK, storage.File{ID: "cloud-ok", Path: cloudPathOK, Size: int64(len(data)), Hashes: map[uint32]string{2: sha}}); err != nil {
		t.Fatalf("markVerifiedRecord failed: %v", err)
	}
	checkState(trOK, "imported")
}
