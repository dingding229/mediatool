package playeraccess

import (
	"errors"
	"strings"
	"testing"
)

func TestExactPrefixEmptyAndCaseSensitiveUA(t *testing.T) {
	p := Policy{Enabled: true, Revision: 3, Rules: []Rule{{ID: "prefix", MatchType: "prefix", UserAgent: "SenPlayer/", Enabled: true}, {ID: "exact", MatchType: "exact", UserAgent: "SenPlayer/1.0", Enabled: true}, {ID: "disabled", MatchType: "exact", UserAgent: "VLC/3", Enabled: false}}}
	for _, c := range []struct {
		ua      string
		allowed bool
		rule    string
	}{{"SenPlayer/1.0", true, "exact"}, {"SenPlayer/2.0", true, "prefix"}, {"senplayer/1.0", false, ""}, {"Mozilla/5.0 SenPlayer/1.0", false, ""}, {"", false, ""}, {"VLC/3", false, ""}, {"SenPlayer/1.0\x00", false, ""}} {
		d := p.Decide(c.ua)
		if d.Allowed != c.allowed || d.RuleID != c.rule || d.PolicyRevision != 3 {
			t.Fatal(c, d)
		}
	}
	p.Enabled = false
	if !p.Decide("").Allowed {
		t.Fatal("disabled policy changed existing behavior")
	}
	if p.Decide(strings.Repeat("x", 4097)).Allowed {
		t.Fatal("invalid UA allowed")
	}
	ua := "UA"
	id := ObservationID(ua)
	if id == "" || id != ObservationID(strings.Join([]string{"U", "A"}, "")) {
		t.Fatal("same UA must have a stable, nonempty identity")
	}
	if id == ObservationID("ua") || id == ObservationID("UA/2") {
		t.Fatal("different UAs must have different identities")
	}
}
func TestPolicyInputValidation(t *testing.T) {
	for _, p := range []Policy{{Revision: 0}, {Enabled: true, Revision: 1}, {Revision: 1, Rules: []Rule{{MatchType: "regex", UserAgent: ".*"}}}, {Revision: 1, Rules: []Rule{{MatchType: "prefix", UserAgent: "a"}}}, {Revision: 1, Rules: []Rule{{MatchType: "exact", UserAgent: "a\nb"}}}, {Revision: 1, Rules: []Rule{{MatchType: "exact", UserAgent: strings.Repeat("x", 4097)}}}, {Revision: 1, Rules: []Rule{{MatchType: "exact", UserAgent: "UA"}, {MatchType: "exact", UserAgent: "UA"}}}, {Revision: 1, Rules: []Rule{{ID: "invalid", MatchType: "exact", UserAgent: "UA"}}}} {
		if p.Validate() == nil {
			t.Fatal("invalid policy", p)
		}
	}
	p := Policy{Enabled: true, Revision: 1, Rules: []Rule{{MatchType: "exact", UserAgent: " UA ", Enabled: true}}}
	if p.Validate() != nil {
		t.Fatal("valid policy")
	}
	if !ValidUA("中文播放器/1.0") || ValidUA("UA\t") {
		t.Fatal("validation")
	}
}
func TestPlaybackEntryBoundary(t *testing.T) {
	for _, c := range []struct{ path, entry string }{{"/api/v1/cloudStorage/strm302", "strm"}, {"/emby/Items/11/PlaybackInfo", "emby"}, {"/emby/Videos/11/original.mkv", "emby"}, {"/emby/EmBy//videos/11/master.m3u8", "emby"}, {"/emby/Audio/11/universal", "emby"}, {"/emby/Items/11/Download", "emby"}, {"/emby/LiveTv/LiveStream/id/stream.ts", "emby"}, {"/emby/Sync/id/File", "emby"}, {"/emby/Videos/11/Subtitles/0/Stream.srt", ""}, {"/emby/Audio/11/Attachments/a", ""}, {"/emby/Items/11", ""}, {"/emby/Users/AuthenticateByName", ""}, {"/emby/web/index.html", ""}, {"/api/v1/media-server/providers", ""}, {"/watch", ""}, {"/api/v1/player-access/policy", ""}, {"/embyNotMount/Videos/11/stream", ""}} {
		if got := Entry(c.path); got != c.entry {
			t.Fatal(c, got)
		}
	}
}

func TestS17ValidateReturnsChineseMessagesWrappingErrInvalid(t *testing.T) {
	cases := []struct {
		name      string
		policy    Policy
		wantWrap  bool
		wantMatch string
	}{
		{name: "invalid_mode", policy: Policy{Enabled: true, Mode: "allowlist", Revision: 1}, wantWrap: true, wantMatch: "准入模式无效"},
		{name: "invalid_revision", policy: Policy{Enabled: false, Mode: "off", Revision: 0}, wantWrap: true, wantMatch: "版本号无效"},
		{name: "duplicate_rule", policy: Policy{Enabled: true, Mode: "whitelist", Revision: 1, Rules: []Rule{{MatchType: "exact", UserAgent: "Lavf", Enabled: true}, {MatchType: "exact", UserAgent: "Lavf", Enabled: true}}}, wantWrap: true, wantMatch: "重复"},
		{name: "empty_whitelist", policy: Policy{Enabled: true, Mode: "whitelist", Revision: 1}, wantWrap: false, wantMatch: "至少一条"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.policy.Validate()
			if err == nil {
				t.Fatalf("expected error for %s", tc.name)
			}
			if tc.wantWrap && !errors.Is(err, ErrInvalid) {
				t.Fatalf("expected errors.Is(err, ErrInvalid) for %s, got %v", tc.name, err)
			}
			if strings.Contains(err.Error(), "invalid player UA policy") {
				t.Fatalf("error leaked raw English message: %q", err.Error())
			}
			if !strings.Contains(err.Error(), tc.wantMatch) {
				t.Fatalf("expected error containing %q, got %q", tc.wantMatch, err.Error())
			}
		})
	}
}
