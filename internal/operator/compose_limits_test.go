package operator

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// The published template must keep existing deployments unlimited, and its
// limits must be literal values because operator tools refuse interpolation.
func TestComposeTemplateLimitsDefaultToUnlimited(t *testing.T) {
	raw, err := os.ReadFile("../../docker-compose.yml")
	if err != nil {
		t.Fatal(err)
	}
	_, app, ok := strings.Cut(string(raw), "\n  app:\n")
	app, _, end := strings.Cut(app, "\n  postgres:\n")
	if !ok || !end {
		t.Fatal("app service not found")
	}
	for _, line := range []string{`(?m)^    cpus: 0$`, `(?m)^    mem_limit: 0$`, `(?m)^      GOMEMLIMIT: "off"(?: #.*)?$`} {
		if !regexp.MustCompile(line).MatchString(app) {
			t.Errorf("app template lacks %s", line)
		}
	}
	for line := range strings.Lines(string(raw)) {
		if !strings.HasPrefix(line, "#") && strings.Contains(line, "${") {
			t.Errorf("interpolation: %s", line)
		}
	}
}
