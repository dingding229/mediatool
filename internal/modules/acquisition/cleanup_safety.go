package acquisition

import (
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	deferutil "media-tool/internal/platform/cleanup"
	"os"
	"path"
	"strings"
)

type cleanupFileCheck struct {
	relativePath  string
	mediaState    string
	localSize     int64
	hasTransfer   bool
	transferState string
	hasSHA1       bool
	cloudState    string
	cloudSize     *int64
}

func cleanupFileLabel(rel string) string {
	trimmed := strings.TrimSpace(rel)
	if trimmed == "" {
		return "未命名文件"
	}
	return path.Base(trimmed)
}

func transferStateLabel(state string) string {
	switch state {
	case "":
		return "未创建转存"
	case "verified":
		return "已校验待完成入库"
	case "uploading":
		return "上传中"
	case "pending":
		return "待上传"
	case "paused":
		return "已暂停"
	case "failed":
		return "转存失败"
	case "cancelled":
		return "已取消"
	default:
		return state
	}
}

// evaluateCleanupSafety inspects download_files rows without loosening any
// safety invariant and returns a specific Chinese explanation naming affected
// files and counts whenever cleanup must be blocked.
func evaluateCleanupSafety(rows []cleanupFileCheck) string {
	if len(rows) == 0 {
		return "任务没有文件记录，安全保护不清理"
	}
	var notImported []string
	var notImportedState string
	var missingSHA1 []string
	var missingCloud []string
	var sizeMismatch []string
	for _, r := range rows {
		if r.mediaState == "non_media" || r.mediaState == "sample" {
			continue
		}
		name := cleanupFileLabel(r.relativePath)
		if !r.hasTransfer || r.transferState != "imported" {
			notImported = append(notImported, name)
			if notImportedState == "" {
				notImportedState = transferStateLabel(r.transferState)
			}
			continue
		}
		if !r.hasSHA1 {
			missingSHA1 = append(missingSHA1, name)
			continue
		}
		if r.cloudState != "present" {
			missingCloud = append(missingCloud, name)
			continue
		}
		if r.cloudSize == nil || *r.cloudSize != r.localSize {
			sizeMismatch = append(sizeMismatch, name)
		}
	}
	if len(notImported) > 0 {
		return fmt.Errorf("有 %d 个媒体文件未完成转存或入库（%s，当前状态：%s），请先完成转存/入库后再清理", len(notImported), notImported[0], notImportedState).Error()
	}
	if len(missingSHA1) > 0 {
		return fmt.Errorf("有 %d 个媒体文件缺少 source_sha1 校验记录（%s），安全保护不清理", len(missingSHA1), missingSHA1[0]).Error()
	}
	if len(missingCloud) > 0 {
		return fmt.Errorf("有 %d 个媒体文件的云端文件缺失或状态异常（%s），安全保护不清理", len(missingCloud), missingCloud[0]).Error()
	}
	if len(sizeMismatch) > 0 {
		return fmt.Errorf("有 %d 个媒体文件的云端文件大小与本地不一致（%s），安全保护不清理", len(sizeMismatch), sizeMismatch[0]).Error()
	}
	return ""
}

// inspectLocalFileForCleanup verifies a managed local source file before cleanup.
// Per the 2026-12-04 owner rule: if the local file (or local root directory) no
// longer exists (os.ErrNotExist), it is treated as already cleaned (missing=true,
// err=nil). Non-ErrNotExist errors (permissions, I/O), symlinks (including
// dangling symlinks via Lstat), size changes, and SHA1 mismatches still block.
func inspectLocalFileForCleanup(root *os.Root, rel string, expectedSize int64, expectedSHA1 string) (missing bool, err error) {
	if rel == "" || path.IsAbs(rel) || strings.HasPrefix(rel, "../") || path.Clean(rel) != rel || strings.Contains(rel, "\\") {
		return false, errors.New("本地路径不安全")
	}
	if root == nil {
		return true, nil
	}
	lstat, err := root.Lstat(rel)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return true, nil
		}
		return false, err
	}
	if !lstat.Mode().IsRegular() {
		return false, errors.New("本地源文件存在符号链接或非常规文件，保留源文件")
	}
	if lstat.Size() != expectedSize {
		return false, errors.New("本地源文件已变化")
	}
	file, err := root.Open(rel)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return true, nil
		}
		return false, err
	}
	defer deferutil.Close(file, "Read/descriptor teardown only; primary operations handle their own I/O result")
	stat, err := file.Stat()
	if err != nil || !stat.Mode().IsRegular() || stat.Size() != expectedSize {
		return false, errors.New("本地源文件已变化")
	}
	h := sha1.New()
	if _, err = io.Copy(h, file); err != nil || !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), expectedSHA1) {
		return false, errors.New("本地SHA1已变化，保留源文件")
	}
	return false, nil
}

// inspectInventoryFileForCleanup verifies a file reported by the downloader's
// torrent file list against the local root using Lstat (so dangling symlinks
// are detected and blocked rather than treated as missing).
func inspectInventoryFileForCleanup(root *os.Root, name string, expectedSize int64, tracked bool) (present bool, err error) {
	if name == "" || path.IsAbs(name) || path.Clean(name) != name || strings.HasPrefix(name, "../") || strings.Contains(name, "\\") {
		return false, errors.New("种子文件路径不安全")
	}
	if root == nil {
		return false, nil
	}
	stat, statErr := root.Lstat(name)
	if !tracked {
		if errors.Is(statErr, os.ErrNotExist) {
			return false, nil
		}
		return true, errors.New("qB文件清单包含本程序未登记的实际文件，不删除")
	}
	if statErr != nil {
		if errors.Is(statErr, os.ErrNotExist) {
			return false, nil
		}
		return false, statErr
	}
	if !stat.Mode().IsRegular() || stat.Size() != expectedSize {
		return false, errors.New("本地文件清单变化或存在符号链接，不删除")
	}
	return true, nil
}
