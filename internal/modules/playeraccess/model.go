// Package playeraccess owns optional UA-based player admission, not media
// identity or file authorization. User-Agent remains client-controlled.
package playeraccess

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"media-tool/internal/modules/playeraccess/clientinfo"
	uuidcheck "media-tool/internal/platform/identity"
	"strings"
	"time"
	"unicode/utf8"
)

const MaxUABytes = clientinfo.MaxUABytes
const MaxRules = 128
const MaxObservations = 2000

var (
	ErrInvalid     = errors.New("invalid player UA policy")
	ErrConflict    = errors.New("player UA policy revision changed")
	ErrNotFound    = errors.New("player UA observation not found")
	ErrUnavailable = errors.New("player UA policy unavailable")
)

type invalidPolicyError struct{ msg string }

func (e invalidPolicyError) Error() string { return e.msg }
func (e invalidPolicyError) Unwrap() error { return ErrInvalid }

type Rule struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	MatchType string `json:"matchType"`
	UserAgent string `json:"userAgent"`
	Enabled   bool   `json:"enabled"`
}
type Policy struct {
	Enabled        bool      `json:"enabled"`
	Mode           string    `json:"mode"`
	BlacklistRules []Rule    `json:"blacklistRules"`
	Revision       int64     `json:"revision"`
	UpdatedAt      time.Time `json:"updatedAt"`
	Rules          []Rule    `json:"rules"`
}
type Decision struct {
	Allowed        bool   `json:"allowed"`
	Reason         string `json:"reason"`
	RuleID         string `json:"ruleId"`
	PolicyRevision int64  `json:"policyRevision"`
}
type Request struct {
	UserAgent, Entry, Method, ClientIP, ConnectionIP, IPSource string
	IPPublic                                                   bool
}
type Observation struct {
	ID                 string    `json:"id"`
	UserAgent          string    `json:"userAgent"`
	FirstSeenAt        time.Time `json:"firstSeenAt"`
	LastSeenAt         time.Time `json:"lastSeenAt"`
	RequestCount       int64     `json:"requestCount"`
	AllowedCount       int64     `json:"allowedCount"`
	DeniedCount        int64     `json:"deniedCount"`
	LastAllowed        bool      `json:"lastAllowed"`
	LastReason         string    `json:"lastReason"`
	LastEntry          string    `json:"lastEntry"`
	LastMethod         string    `json:"lastMethod"`
	LastClientIP       string    `json:"lastClientIp"`
	LastRuleID         string    `json:"lastRuleId"`
	LastPolicyRevision int64     `json:"lastPolicyRevision"`
	Whitelisted        bool      `json:"whitelisted"`
	Blacklisted        bool      `json:"blacklisted"`
	MatchedRuleID      string    `json:"matchedRuleId"`
}
type Page struct {
	Items          []Observation `json:"items"`
	Total          int           `json:"total"`
	Page           int           `json:"page"`
	PageSize       int           `json:"pageSize"`
	MaxRecords     int           `json:"maxRecords"`
	PolicyRevision int64         `json:"policyRevision"`
}

func ValidUA(ua string) bool         { return clientinfo.ValidUA(ua) }
func ObservationID(ua string) string { d := sha256.Sum256([]byte(ua)); return hex.EncodeToString(d[:]) }
func validID(s string) bool          { return uuidcheck.UUID(s) }
func validObservationID(id string) bool {
	if len(id) != 64 {
		return false
	}
	_, err := hex.DecodeString(id)
	return err == nil && strings.ToLower(id) == id
}

// EffectiveMode keeps the pre-migration enabled flag a whitelist unless an
// explicit mode was supplied. Persisted policies always carry a mode.
func (p Policy) EffectiveMode() string {
	if p.Mode != "" {
		return p.Mode
	}
	if p.Enabled {
		return "whitelist"
	}
	return "off"
}
func (p Policy) Validate() error {
	mode := p.EffectiveMode()
	if p.Revision < 1 {
		return invalidPolicyError{msg: "策略版本号无效，请刷新页面后重试"}
	}
	if mode != "off" && mode != "whitelist" && mode != "blacklist" {
		return invalidPolicyError{msg: "准入模式无效，仅支持关闭、白名单模式或黑名单模式"}
	}
	ids := map[string]bool{}
	for _, rules := range [][]Rule{p.Rules, p.BlacklistRules} {
		if len(rules) > MaxRules {
			return invalidPolicyError{msg: "播放器 UA 规则数量超过上限（最多 128 条）"}
		}
		seen := map[string]bool{}
		for _, r := range rules {
			if !ValidUA(r.UserAgent) || strings.TrimSpace(r.UserAgent) == "" || r.MatchType != "exact" && r.MatchType != "prefix" && r.MatchType != "contains" || r.MatchType != "exact" && len(r.UserAgent) < 3 || !utf8.ValidString(r.Label) || utf8.RuneCountInString(r.Label) > 80 || strings.ContainsAny(r.Label, "\x00\r\n") {
				return invalidPolicyError{msg: "存在无效的 User-Agent 规则（前缀/包含匹配至少 3 个字符，备注不超过 80 字）"}
			}
			if r.ID != "" && (!validID(r.ID) || ids[r.ID]) {
				return invalidPolicyError{msg: "存在无效或重复的规则 ID，请刷新后重试"}
			}
			if r.ID != "" {
				ids[r.ID] = true
			}
			key := r.MatchType + ":" + r.UserAgent
			if seen[key] {
				return invalidPolicyError{msg: "列表中存在重复的 User-Agent 匹配规则"}
			}
			seen[key] = true
		}
	}
	active := 0
	for _, r := range p.Rules {
		if r.Enabled {
			active++
		}
	}
	if mode == "whitelist" && active == 0 {
		return errors.New("启用播放器限制前，请先添加至少一条启用的UA白名单规则")
	}
	return nil
}
func Match(rules []Rule, ua string) string {
	if ua == "" || !ValidUA(ua) {
		return ""
	}
	// Prefer exact identities over broader prefixes; stable ordering makes the
	// recorded rule deterministic without changing the allow result.
	for _, kind := range []string{"exact", "prefix", "contains"} {
		for _, r := range rules {
			if r.Enabled && r.MatchType == kind && (kind == "exact" && ua == r.UserAgent || kind == "prefix" && strings.HasPrefix(ua, r.UserAgent) || kind == "contains" && strings.Contains(ua, r.UserAgent)) {
				return r.ID
			}
		}
	}
	return ""
}
func (p Policy) Decide(ua string) Decision {
	d := Decision{PolicyRevision: p.Revision}
	if !ValidUA(ua) {
		d.Reason = "invalid_ua"
		return d
	}
	switch p.EffectiveMode() {
	case "off":
		d.Allowed = true
		d.Reason = "restriction_disabled"
	case "whitelist":
		d.RuleID = Match(p.Rules, ua)
		d.Allowed = d.RuleID != ""
		d.Reason = "ua_not_whitelisted"
		if d.Allowed {
			d.Reason = "whitelisted"
		}
	case "blacklist":
		d.RuleID = Match(p.BlacklistRules, ua)
		d.Allowed = d.RuleID == ""
		d.Reason = "not_blacklisted"
		if !d.Allowed {
			d.Reason = "blacklisted"
		}
	default:
		d.Reason = "invalid_policy"
	}
	return d
}
