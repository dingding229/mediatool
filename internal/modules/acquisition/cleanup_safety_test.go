package acquisition

import (
	"crypto/sha1"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEvaluateCleanupSafetyReasons(t *testing.T) {
	size100 := int64(100)
	size90 := int64(90)

	t.Run("no_files", func(t *testing.T) {
		got := evaluateCleanupSafety(nil)
		if !strings.Contains(got, "没有文件记录") {
			t.Fatalf("got %q", got)
		}
	})
	t.Run("not_imported_verified", func(t *testing.T) {
		got := evaluateCleanupSafety([]cleanupFileCheck{{
			relativePath:  "dir/movie.mkv",
			mediaState:    "imported",
			localSize:     100,
			hasTransfer:   true,
			transferState: "verified",
			hasSHA1:       true,
			cloudState:    "present",
			cloudSize:     &size100,
		}})
		if !strings.Contains(got, "1 个媒体文件未完成转存或入库") || !strings.Contains(got, "movie.mkv") || !strings.Contains(got, "已校验待完成入库") {
			t.Fatalf("got %q", got)
		}
	})
	t.Run("missing_sha1", func(t *testing.T) {
		got := evaluateCleanupSafety([]cleanupFileCheck{{
			relativePath:  "dir/a.mkv",
			mediaState:    "imported",
			localSize:     100,
			hasTransfer:   true,
			transferState: "imported",
			hasSHA1:       false,
			cloudState:    "present",
			cloudSize:     &size100,
		}})
		if !strings.Contains(got, "缺少 source_sha1") || !strings.Contains(got, "a.mkv") {
			t.Fatalf("got %q", got)
		}
	})
	t.Run("cloud_missing", func(t *testing.T) {
		got := evaluateCleanupSafety([]cleanupFileCheck{{
			relativePath:  "dir/b.mkv",
			mediaState:    "imported",
			localSize:     100,
			hasTransfer:   true,
			transferState: "imported",
			hasSHA1:       true,
			cloudState:    "",
			cloudSize:     nil,
		}})
		if !strings.Contains(got, "云端文件缺失") || !strings.Contains(got, "b.mkv") {
			t.Fatalf("got %q", got)
		}
	})
	t.Run("size_mismatch", func(t *testing.T) {
		got := evaluateCleanupSafety([]cleanupFileCheck{{
			relativePath:  "dir/c.mkv",
			mediaState:    "imported",
			localSize:     100,
			hasTransfer:   true,
			transferState: "imported",
			hasSHA1:       true,
			cloudState:    "present",
			cloudSize:     &size90,
		}})
		if !strings.Contains(got, "大小与本地不一致") || !strings.Contains(got, "c.mkv") {
			t.Fatalf("got %q", got)
		}
	})
	t.Run("safe_all_imported", func(t *testing.T) {
		got := evaluateCleanupSafety([]cleanupFileCheck{
			{
				relativePath:  "dir/sample.mkv",
				mediaState:    "sample",
				localSize:     10,
				hasTransfer:   false,
				transferState: "",
			},
			{
				relativePath:  "dir/ok.mkv",
				mediaState:    "imported",
				localSize:     100,
				hasTransfer:   true,
				transferState: "imported",
				hasSHA1:       true,
				cloudState:    "present",
				cloudSize:     &size100,
			},
		})
		if got != "" {
			t.Fatalf("expected empty safe result, got %q", got)
		}
	})
}

func TestInspectLocalFileForCleanup(t *testing.T) {
	dir := t.TempDir()
	data := []byte("cleanup-local-check")
	sum := sha1.Sum(data)
	sha := hex.EncodeToString(sum[:])

	if err := os.WriteFile(filepath.Join(dir, "ok.mkv"), data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(dir, "nonexistent-target.mkv"), filepath.Join(dir, "dangling.mkv")); err != nil {
		t.Fatal(err)
	}

	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()

	t.Run("missing_file_treated_as_cleaned", func(t *testing.T) {
		missing, err := inspectLocalFileForCleanup(root, "gone.mkv", int64(len(data)), sha)
		if err != nil || !missing {
			t.Fatalf("expected missing=true err=nil, got missing=%v err=%v", missing, err)
		}
	})

	t.Run("missing_root_treated_as_cleaned", func(t *testing.T) {
		missing, err := inspectLocalFileForCleanup(nil, "sub/gone.mkv", int64(len(data)), sha)
		if err != nil || !missing {
			t.Fatalf("expected missing=true err=nil when root is nil, got missing=%v err=%v", missing, err)
		}
	})

	t.Run("unsafe_path_blocked_even_when_root_nil", func(t *testing.T) {
		if _, err := inspectLocalFileForCleanup(nil, "../escape.mkv", 10, sha); err == nil {
			t.Fatal("expected unsafe path error")
		}
		if _, err := inspectLocalFileForCleanup(nil, "/abs.mkv", 10, sha); err == nil {
			t.Fatal("expected absolute path error")
		}
	})

	t.Run("dangling_symlink_blocked", func(t *testing.T) {
		if _, err := inspectLocalFileForCleanup(root, "dangling.mkv", int64(len(data)), sha); err == nil {
			t.Fatal("expected dangling symlink to be blocked via Lstat")
		}
		if _, err := inspectInventoryFileForCleanup(root, "dangling.mkv", int64(len(data)), true); err == nil {
			t.Fatal("expected dangling symlink in inventory to be blocked via Lstat")
		}
	})

	t.Run("present_file_verified", func(t *testing.T) {
		missing, err := inspectLocalFileForCleanup(root, "ok.mkv", int64(len(data)), sha)
		if err != nil || missing {
			t.Fatalf("expected missing=false err=nil, got missing=%v err=%v", missing, err)
		}
		if _, err := inspectLocalFileForCleanup(root, "ok.mkv", int64(len(data)), "0000000000000000000000000000000000000000"); err == nil {
			t.Fatal("expected sha1 mismatch to block")
		}
	})

	t.Run("permission_error_blocked", func(t *testing.T) {
		if os.Geteuid() == 0 {
			t.Skip("running as root bypasses chmod 000")
		}
		locked := filepath.Join(dir, "locked.mkv")
		if err := os.WriteFile(locked, data, 0000); err != nil {
			t.Fatal(err)
		}
		defer os.Chmod(locked, 0600)
		if _, err := inspectLocalFileForCleanup(root, "locked.mkv", int64(len(data)), sha); err == nil {
			t.Fatal("expected permission error to block")
		}
	})
}
