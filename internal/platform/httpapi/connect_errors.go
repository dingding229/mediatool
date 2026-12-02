package httpapi

import (
	"context"
	"errors"
	"net"
	"regexp"
	"strings"
)

var (
	reCredentialInURL = regexp.MustCompile(`(?i)(https?|socks5h?)://[^/\s@]+@`)
	reQuerySecret     = regexp.MustCompile(`\?[^\s"'<>]+`)
)

func sanitizeConnectMessage(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	s = reCredentialInURL.ReplaceAllString(s, "$1://<redacted>@")
	s = reQuerySecret.ReplaceAllString(s, "?<redacted>")
	s = strings.ReplaceAll(s, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	if runes := []rune(s); len(runes) > 240 {
		s = string(runes[:240]) + "..."
	}
	return s
}

// classifyConnectError produces a safe user-facing message (never exposing credentials)
// and a structured reason code: refused | timeout | unauthorized | proxy | dns | tls | unreachable | invalid.
func classifyConnectError(resultMsg string, err error) (string, string) {
	msg := sanitizeConnectMessage(resultMsg)
	rawErr := ""
	if err != nil {
		rawErr = sanitizeConnectMessage(err.Error())
	}
	if msg == "" {
		msg = rawErr
	}
	combined := strings.ToLower(msg + " " + rawErr)

	reason := "unreachable"
	switch {
	case errors.Is(err, context.DeadlineExceeded) || strings.Contains(combined, "timeout") || strings.Contains(combined, "deadline exceeded") || strings.Contains(combined, "超时"):
		reason = "timeout"
	case strings.Contains(combined, "proxy") || strings.Contains(combined, "代理") || strings.Contains(combined, "socks"):
		reason = "proxy"
	case strings.Contains(combined, "connection refused") || strings.Contains(combined, "拒绝连接"):
		reason = "refused"
	case strings.Contains(combined, "401") || strings.Contains(combined, "403") || strings.Contains(combined, "unauthorized") || strings.Contains(combined, "forbidden") || strings.Contains(combined, "cookie") || strings.Contains(combined, "登录") || strings.Contains(combined, "认证") || strings.Contains(combined, "凭据") || strings.Contains(combined, "密码"):
		reason = "unauthorized"
	case strings.Contains(combined, "no such host") || strings.Contains(combined, "lookup ") || strings.Contains(combined, "dns"):
		reason = "dns"
	case strings.Contains(combined, "x509") || strings.Contains(combined, "tls") || strings.Contains(combined, "certificate") || strings.Contains(combined, "证书"):
		reason = "tls"
	default:
		var netErr net.Error
		if errors.As(err, &netErr) && netErr.Timeout() {
			reason = "timeout"
		} else if msg == "" {
			reason = "invalid"
		}
	}

	if msg == "" {
		switch reason {
		case "timeout":
			msg = "连接超时，请检查目标地址与网络"
		case "proxy":
			msg = "代理连接失败，请核对代理地址与认证"
		case "refused":
			msg = "目标端口拒绝连接，请检查服务是否运行"
		case "unauthorized":
			msg = "认证失败，请核对账号、密码、Cookie 或令牌"
		case "dns":
			msg = "域名解析失败，请核对主机名与 DNS 配置"
		case "tls":
			msg = "TLS 证书校验失败"
		default:
			msg = "请核对地址、凭据与网络配置"
		}
	}
	return msg, reason
}
