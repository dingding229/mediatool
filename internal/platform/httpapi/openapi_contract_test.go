package httpapi

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
)

type recordingMux struct {
	*http.ServeMux
	patterns []string
}

func (m *recordingMux) Handle(p string, h http.Handler) {
	m.patterns = append(m.patterns, p)
	m.ServeMux.Handle(p, h)
}
func (m *recordingMux) HandleFunc(p string, h func(http.ResponseWriter, *http.Request)) {
	m.patterns = append(m.patterns, p)
	m.ServeMux.HandleFunc(p, h)
}

// Uses the exact same constructor and registration calls as New. No AST-based
// list or manually maintained list can silently omit a dynamic registration.
func TestRuntimeManagementRegistrationsMatchOpenAPI(t *testing.T) {
	m := &recordingMux{ServeMux: http.NewServeMux()}
	_ = newWithMux(cfg(), Dependencies{}, m)
	raw, e := os.ReadFile(filepath.Join("..", "..", "..", "api", "openapi.yaml"))
	if e != nil {
		t.Fatal(e)
	}
	var doc struct {
		StaticMounts []struct {
			Path string `json:"path"`
			MIME string `json:"mime"`
		} `json:"x-static-mounts"`
		Paths map[string]map[string]struct {
			Listener     string                `json:"x-listener"`
			Registration string                `json:"x-go-registration"`
			DynamicMount bool                  `json:"x-dynamic-mount"`
			Security     []map[string][]string `json:"security"`
		} `json:"paths"`
	}
	if e = json.Unmarshal(raw, &doc); e != nil {
		t.Fatal(e)
	}
	if len(doc.StaticMounts) < 5 {
		t.Fatalf("expected x-static-mounts PWA inventory, got %d", len(doc.StaticMounts))
	}
	actual, documented := map[string]bool{}, map[string]bool{}
	for _, p := range m.patterns {
		if actual[p] {
			t.Fatal("duplicate runtime pattern", p)
		}
		actual[p] = true
	}
	dynamicMounts := map[string]bool{}
	for path, methods := range doc.Paths {
		for method, op := range methods {
			if op.Listener != "management" {
				continue
			}
			documented[op.Registration] = true
			if op.DynamicMount {
				dynamicMounts[path] = true
			}
			// Verify (method, path, auth class / external scope) consistency
			mUpper := strings.ToUpper(method)
			if strings.HasPrefix(path, "/api/external/v1/") {
				hasBearer := false
				for _, sec := range op.Security {
					for k := range sec {
						if strings.Contains(strings.ToLower(k), "bearer") || strings.Contains(strings.ToLower(k), "external") {
							hasBearer = true
						}
					}
				}
				if !hasBearer {
					t.Errorf("external route %s %s missing bearer/external security scheme", mUpper, path)
				}
			}
		}
	}
	for _, requiredDynamic := range []string{"/api/{path}", "/{path}", "/api/v1/plugin/{instance}/{path}"} {
		if !dynamicMounts[requiredDynamic] {
			t.Errorf("expected dynamic mount flag on %s", requiredDynamic)
		}
	}
	if !reflect.DeepEqual(actual, documented) {
		keys := func(m map[string]bool) []string {
			out := []string{}
			for k := range m {
				out = append(out, k)
			}
			sort.Strings(out)
			return out
		}
		for _, p := range keys(actual) {
			if !documented[p] {
				t.Error("missing", p)
			}
		}
		for _, p := range keys(documented) {
			if !actual[p] {
				t.Error("extra", p)
			}
		}
	}
	t.Logf("runtime management patterns=%d, missing/extra=0", len(actual))
}
