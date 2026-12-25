package library

import (
	"errors"
	"strings"
	"testing"

	"media-tool/internal/modules/jobs"
	"media-tool/internal/modules/storage"
)

// A rescan of an unchanged library must not rewrite cloud_files (its state
// trigger requeues native.assign); every real difference still needs indexFile.
func TestRescanSkipsUnchangedFilesOnly(t *testing.T) {
	ctx, e, connection := scanWorkbenchFixture(t)
	if _, err := e.DB.Exec(ctx, `INSERT INTO storage_connections(id,name,provider)VALUES($1,'known fixture','clouddrive2')`, connection); err != nil {
		t.Fatal(err)
	}
	scan, err := e.Start(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	var revision int64
	if err = e.DB.QueryRow(ctx, `UPDATE library_scans SET state='running' WHERE id=$1 RETURNING integration_revision`, scan).Scan(&revision); err != nil {
		t.Fatal(err)
	}
	file := func(name string) storage.File {
		return storage.File{ID: "id-" + name, Name: name, Path: "/115/Media/" + name, Size: 10, Hashes: map[uint32]string{2: strings.Repeat("a", 40)}}
	}
	bound, loose, plain := file("bound.mkv"), file("loose.mkv"), file("plain.srt")
	plain.Hashes = nil
	all := []storage.File{bound, loose, plain}
	if ok, err := e.indexNewBatch(ctx, scan, 1, connection, revision, all); err != nil || !ok {
		t.Fatal(ok, err)
	}
	asset := jobs.UUID()
	if _, err = e.DB.Exec(ctx, `INSERT INTO media_assets(id,cloud_file_id)SELECT $1,id FROM cloud_files WHERE storage_id=$2 AND full_path=$3`, asset, connection, bound.Path); err != nil {
		t.Fatal(err)
	}
	reset := func() {
		t.Helper()
		for _, sql := range []string{`DELETE FROM library_scan_seen`, `DELETE FROM library_candidates`, `DELETE FROM jobs WHERE kind='native.assign'`} {
			if _, err := e.DB.Exec(ctx, sql); err != nil {
				t.Fatal(err)
			}
		}
	}
	number := func(sql string) (n int) {
		t.Helper()
		if err := e.DB.QueryRow(ctx, sql).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	var before, after string
	stamp := `SELECT string_agg(id::text||updated_at::text||xmin::text,',' ORDER BY id) FROM cloud_files`
	reset()
	if err = e.DB.QueryRow(ctx, stamp).Scan(&before); err != nil {
		t.Fatal(err)
	}
	for range 2 { // Repeated evidence for one scan is idempotent.
		if rest, err := e.seenKnownBatch(ctx, scan, 1, connection, revision, all); err != nil || len(rest) != 0 {
			t.Fatal("unchanged files not recognised", rest, err)
		}
	}
	if err = e.DB.QueryRow(ctx, stamp).Scan(&after); err != nil || after != before {
		t.Fatal("unchanged rows rewritten", err)
	}
	if number(`SELECT count(*) FROM library_scan_seen`) != 3 || number(`SELECT count(*) FROM jobs WHERE kind='native.assign'`) != 0 {
		t.Fatal("coverage lost or assignment requeued")
	}
	// Only a video without an asset is offered for confirmation again.
	if number(`SELECT count(*) FROM library_candidates`) != 1 || number(`SELECT count(*) FROM library_candidates c JOIN cloud_files f ON f.id=c.file_id WHERE f.full_path='`+loose.Path+`'`) != 1 {
		t.Fatal("candidate evidence changed")
	}

	resized, moved, replaced, rehashed, fresh := bound, bound, bound, bound, file("fresh.mkv")
	resized.Size++
	moved.Path = "/115/Media/moved.mkv"
	replaced.ID = "other"
	rehashed.Hashes = map[uint32]string{2: strings.Repeat("b", 40)}
	for _, changed := range []storage.File{resized, moved, replaced, rehashed, fresh} {
		reset()
		rest, err := e.seenKnownBatch(ctx, scan, 1, connection, revision, []storage.File{changed, loose})
		if err != nil || len(rest) != 1 || rest[0].Path != changed.Path || rest[0].ID != changed.ID || number(`SELECT count(*) FROM library_scan_seen`) != 1 {
			t.Fatal("changed file bypassed identity checks", changed, rest, err)
		}
	}
	duplicate := loose
	duplicate.Path = "/115/Media/duplicate.mkv"
	if rest, err := e.seenKnownBatch(ctx, scan, 1, connection, revision, []storage.File{loose, duplicate}); err != nil || len(rest) != 2 {
		t.Fatal("ambiguous identity took the fast path", rest, err)
	}
	for _, sql := range []string{`UPDATE cloud_files SET missing_scan_count=1`, `UPDATE cloud_files SET missing_scan_count=0,state='missing'`, `UPDATE cloud_files SET state='present',missing_since=now()`} {
		if _, err = e.DB.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
		if rest, err := e.seenKnownBatch(ctx, scan, 1, connection, revision, all); err != nil || len(rest) != 3 {
			t.Fatal("missing evidence was not reset", sql, rest, err)
		}
	}
	if _, err = e.DB.Exec(ctx, `UPDATE library_scans SET state='paused' WHERE id=$1`, scan); err != nil {
		t.Fatal(err)
	}
	if _, err = e.seenKnownBatch(ctx, scan, 1, connection, revision, all); !errors.Is(err, jobs.ErrOperatorRequired) {
		t.Fatal("paused scan recorded coverage", err)
	}
}
