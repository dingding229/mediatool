package httpapi

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSanitizeConnectMessageRuneTruncation(t *testing.T) {
	// 250 Chinese characters (750 bytes in UTF-8) must truncate at 240 runes without splitting UTF-8.
	longCN := strings.Repeat("连接失败原因说明测试", 25)
	got := sanitizeConnectMessage(longCN)
	if !utf8.ValidString(got) {
		t.Fatalf("expected valid UTF-8 after truncation, got invalid bytes")
	}
	if !strings.HasSuffix(got, "...") {
		t.Fatalf("expected ellipsis suffix, got %q", got)
	}
	body := strings.TrimSuffix(got, "...")
	if len([]rune(body)) != 240 {
		t.Fatalf("expected 240 runes before ellipsis, got %d", len([]rune(body)))
	}

	// Mixed ASCII + Chinese + credentials in URL must redact credentials and remain valid UTF-8.
	mixed := "请求 https://admin:secret123@example.com/api?token=abc 失败：" + strings.Repeat("超时", 130)
	gotMixed := sanitizeConnectMessage(mixed)
	if !utf8.ValidString(gotMixed) {
		t.Fatalf("expected valid UTF-8 for mixed string")
	}
	if strings.Contains(gotMixed, "secret123") || strings.Contains(gotMixed, "token=abc") {
		t.Fatalf("expected secrets redacted, got %q", gotMixed)
	}

	// Short Chinese message (<= 240 runes, > 240 bytes) must NOT be truncated.
	shortCN := strings.Repeat("中文", 80) // 160 runes, 480 bytes
	if gotShort := sanitizeConnectMessage(shortCN); gotShort != shortCN {
		t.Fatalf("expected 160-rune Chinese string untouched, got len=%d runes", len([]rune(gotShort)))
	}
}
