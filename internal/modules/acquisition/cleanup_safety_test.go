package acquisition

import (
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
