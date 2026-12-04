package sitemetrics

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"media-tool/internal/modules/sites"
	"net"
	"net/url"
	"strings"
	"testing"
)

type fakeTimeoutErr struct{}

func (fakeTimeoutErr) Error() string   { return "i/o timeout" }
func (fakeTimeoutErr) Timeout() bool   { return true }
func (fakeTimeoutErr) Temporary() bool { return true }

func TestClassifyCollectionErrorStructuredAndCounterExamples(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want string
	}{
		{"nil", nil, ""},
		{"deadline_ctx", context.DeadlineExceeded, "超时"},
		{"net_timeout", &sites.TransportError{Cause: fakeTimeoutErr{}}, "超时"},
		{"status_401", &sites.StatusError{Code: 401, Cause: sites.ErrAuthentication}, "登录失效"},
		{"status_403_plain", &sites.StatusError{Code: 403, Cause: sites.ErrAuthentication}, "HTTP 403"},
		{"status_403_challenge", &sites.StatusError{Code: 403, Challenge: true, Cause: sites.ErrAuthentication}, "安全挑战"},
		{"status_503", &sites.StatusError{Code: 503, Cause: sites.ErrRequest}, "安全挑战"},
		{"status_502", &sites.StatusError{Code: 502, Cause: sites.ErrRequest}, "HTTP 5xx"},
		{"sentinel_auth", sites.ErrAuthentication, "登录失效"},
		{"sentinel_metrics", sites.ErrMetricsMissing, "页面结构变更"},
		{"transport_url_err", &sites.TransportError{Cause: &url.Error{Op: "Get", URL: "https://pt.example", Err: errors.New("connection refused")}}, "网络连接异常"},
		{"transport_tls_err", &sites.TransportError{Cause: tls.RecordHeaderError{Msg: "bad record"}}, "网络连接异常"},
		{"transport_unexpected_eof", &sites.TransportError{Cause: io.ErrUnexpectedEOF}, "网络连接异常"},
		{"fallback_malformed_http", errors.New(`net/http: HTTP/1.x transport connection broken: malformed HTTP response "\x00\x00\x12\x04"`), "网络连接异常"},

		// False-positive counter-examples: must NOT misclassify based on loose substrings
		{"counter_bytes_403", errors.New("parsed 403 bytes in metadata"), "采集失败"},
		{"counter_url_cookie", errors.New("help page https://example.com/cookie-policy"), "采集失败"},
		{"counter_eof_token", errors.New("field eof_marker missing"), "采集失败"},
		{"counter_proxy_word", errors.New("label proxy_name invalid"), "采集失败"},
		{"counter_verify_503", errors.New("验证字段长度为 503"), "采集失败"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := classifyCollectionError(tc.err)
			if tc.want == "" && got != "" {
				t.Fatalf("expected empty string, got %q", got)
			}
			if tc.want != "" && !strings.Contains(got, tc.want) {
				t.Fatalf("classifyCollectionError(%v) = %q, want substring %q", tc.err, got, tc.want)
			}
		})
	}

	// Ensure net.Error interface stays satisfied by fakeTimeoutErr
	var _ net.Error = fakeTimeoutErr{}
}

func TestSanitizeErrorRedactsCookieAndPasskey(t *testing.T) {
	raw := errors.New("request failed with c_secure_uid=secret123 and passkey=pk_999999 on /index.php")
	got := sites.SanitizeError(raw, "c_secure_uid=secret123", "pk_999999")
	if strings.Contains(got, "secret123") || strings.Contains(got, "pk_999999") {
		t.Fatalf("SanitizeError leaked secret: %q", got)
	}
	if !strings.Contains(got, "[REDACTED]") || !strings.Contains(got, "/index.php") {
		t.Fatalf("SanitizeError did not preserve diagnostic context: %q", got)
	}
}
