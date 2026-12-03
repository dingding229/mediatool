package sitemetrics

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestClassifyCollectionError(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want string
	}{
		{"nil", nil, ""},
		{"cookie_expired", errors.New("HTTP 401 unauthorized: cookie expired"), "登录失效"},
		{"login_chinese", errors.New("未登录或 Cookie 已失效"), "登录失效"},
		{"challenge_403", errors.New("HTTP 403 cloudflare challenge"), "安全挑战"},
		{"timeout_ctx", context.DeadlineExceeded, "超时"},
		{"http2_malformed", errors.New(`net/http: HTTP/1.x transport connection broken: malformed HTTP response "\x00\x00\x12\x04"`), "网络连接异常"},
		{"parser_mismatch", errors.New("站点指标未取得；站点定义或挑战需要适配"), "页面结构变更"},
		{"unknown", errors.New("unexpected failure"), "采集失败"},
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
}
