package acquisition

import (
	"fmt"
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
