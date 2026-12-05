package httpapi

import (
	"strings"
	"testing"
)

func TestLocalizeUserErrorTranslatesEnglishAndPreservesChinese(t *testing.T) {
	if got := localizeUserError("invalid_player_ua", "invalid player UA policy"); !strings.Contains(got, "播放器准入策略") {
		t.Fatalf("expected Chinese player access message, got %q", got)
	}
	if got := localizeUserError("invalid_integration", "unsupported public setting: siteId"); !strings.Contains(got, "不支持的公开配置字段：siteId") {
		t.Fatalf("expected localized unsupported setting message, got %q", got)
	}
	if got := localizeUserError("library_confirm_failed", "series confirmation requires a season and episode coverage"); !strings.Contains(got, "季数与集数") {
		t.Fatalf("expected localized series confirm message, got %q", got)
	}
	if got := localizeUserError("transfer_control_failed", "unsupported control"); !strings.Contains(got, "不支持的传输控制操作") {
		t.Fatalf("expected localized transfer control message, got %q", got)
	}
	zh := "时间段须为不同的合法HH:mm，安静时长须为15–360分钟整数"
	if got := localizeUserError("invalid_idle_update", zh); got != zh {
		t.Fatalf("expected Chinese message preserved verbatim, got %q", got)
	}
}
