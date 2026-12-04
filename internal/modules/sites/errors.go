package sites

import (
	"errors"
	"fmt"
	"strings"
)

// ErrMetricsMissing indicates the site responded without matching expected metric fields.
var ErrMetricsMissing = errors.New("站点指标未取得；站点定义或挑战需要适配")

// ErrChallenge indicates the site returned an explicit anti-bot or security challenge.
var ErrChallenge = errors.New("站点触发安全挑战")

// StatusError carries the structured HTTP status code and challenge marker from
// a site request while still wrapping the base sentinel (ErrAuthentication or ErrRequest).
type StatusError struct {
	Code      int
	Challenge bool
	Cause     error
}

func (e *StatusError) Error() string {
	if e.Challenge {
		return fmt.Sprintf("site HTTP %d challenge: %v", e.Code, e.Cause)
	}
	return fmt.Sprintf("site HTTP %d: %v", e.Code, e.Cause)
}

func (e *StatusError) Unwrap() error {
	return e.Cause
}

// TransportError preserves the underlying net/tls/url/context error for
// structured classification via errors.Is / errors.As while still matching ErrRequest.
type TransportError struct {
	Cause error
}

func (e *TransportError) Error() string {
	if e.Cause == nil {
		return ErrRequest.Error()
	}
	return fmt.Sprintf("%s: %v", ErrRequest.Error(), e.Cause)
}

func (e *TransportError) Unwrap() []error {
	if e.Cause == nil {
		return []error{ErrRequest}
	}
	return []error{ErrRequest, e.Cause}
}

// SanitizeError keeps the diagnostic raw error text for administrator logs
// while stripping any account secret values (Cookie, Passkey, APIKey).
func SanitizeError(err error, secrets ...string) string {
	if err == nil {
		return ""
	}
	out := err.Error()
	for _, s := range secrets {
		trimmed := strings.TrimSpace(s)
		if trimmed == "" {
			continue
		}
		out = strings.ReplaceAll(out, trimmed, "[REDACTED]")
	}
	return out
}
