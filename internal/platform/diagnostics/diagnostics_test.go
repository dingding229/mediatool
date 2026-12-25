package diagnostics

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestValidateAddress(t *testing.T) {
	for address, valid := range map[string]bool{
		"": true, "127.0.0.1:6060": true, "[::1]:6060": true,
		"0.0.0.0:6060": false, ":6060": false, "[::]:6060": false, "localhost:6060": false,
		"127.0.0.2:6060": false, "192.168.1.2:6060": false, "[::ffff:127.0.0.1]:6060": false,
		"127.0.0.1": false, "127.0.0.1:": false, "127.0.0.1:0": false, "127.0.0.1:65536": false, "127.0.0.1:http": false,
	} {
		if err := ValidateAddress(address); (err == nil) != valid {
			t.Errorf("%q: %v", address, err)
		}
	}
}

func get(host, target string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodGet, target, nil)
	r.Host = host
	w := httptest.NewRecorder()
	handler().ServeHTTP(w, r)
	return w
}

func TestOnlySelectedProfilesAreServed(t *testing.T) {
	const host = "127.0.0.1:6060"
	for target, want := range map[string]int{
		"/debug/pprof/heap": 200, "/debug/pprof/heap?debug=1": 200, "/debug/pprof/goroutine?debug=2": 200,
		"/debug/pprof/heap?debug=3": 400, "/debug/pprof/profile?seconds=0": 400, "/debug/pprof/profile?seconds=61": 400,
		"/debug/pprof/": 404, "/debug/pprof/cmdline": 404, "/debug/pprof/symbol": 404, "/debug/pprof/trace": 404, "/": 404,
	} {
		if w := get(host, target); w.Code != want {
			t.Errorf("%s: %d want %d", target, w.Code, want)
		}
	}
	if w := get(host, "/debug/pprof/goroutine?debug=2"); !strings.Contains(w.Body.String(), "TestOnlySelectedProfilesAreServed") {
		t.Error("goroutine stacks missing")
	}
	for _, rebound := range []string{"attacker.example:6060", "attacker.example", ""} {
		if w := get(rebound, "/debug/pprof/heap"); w.Code != 403 {
			t.Errorf("host %q: %d", rebound, w.Code)
		}
	}
	// Importing net/http/pprof anywhere would publish profiles on this mux.
	if _, pattern := http.DefaultServeMux.Handler(httptest.NewRequest(http.MethodGet, "/debug/pprof/", nil)); pattern != "" {
		t.Error("profiles registered on the default mux")
	}
}

func TestCPUProfileIsExclusiveAndStopsWithClient(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	started, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		r := httptest.NewRequest(http.MethodGet, "/debug/pprof/profile?seconds=60", nil).WithContext(ctx)
		r.Host = "[::1]:6060"
		close(started)
		handler().ServeHTTP(httptest.NewRecorder(), r)
	}()
	<-started
	conflict := false
	for deadline := time.Now().Add(5 * time.Second); !conflict && time.Now().Before(deadline); {
		probe, stop := context.WithTimeout(context.Background(), 10*time.Millisecond)
		r := httptest.NewRequest(http.MethodGet, "/debug/pprof/profile?seconds=1", nil).WithContext(probe)
		r.Host = "127.0.0.1:6060"
		w := httptest.NewRecorder()
		handler().ServeHTTP(w, r)
		stop()
		conflict = w.Code == http.StatusConflict
	}
	cancel()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("profile outlived its client")
	}
	if !conflict {
		t.Fatal("overlapping CPU profile was not refused")
	}
}

func TestRunServesUntilCancelled(t *testing.T) {
	free, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := free.Addr().String()
	if err := free.Close(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); Run(ctx, address, slog.New(slog.NewTextHandler(io.Discard, nil))) }()
	status := 0
	for deadline := time.Now().Add(5 * time.Second); status == 0 && time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if response, err := http.Get("http://" + address + "/debug/pprof/heap"); err == nil {
			status = response.StatusCode
			response.Body.Close()
		}
	}
	if status != 200 {
		t.Fatalf("status=%d", status)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("listener outlived the application")
	}
	if c, err := net.Dial("tcp", address); err == nil {
		c.Close()
		t.Fatal("still listening")
	}
}

func TestCPUWatchNeedsSustainedLoadAndIsRateLimited(t *testing.T) {
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	cpu := time.Duration(0)
	var watch cpuWatch
	watch.observe(sample{at: start})
	warned := map[int]report{}
	for minute := 5; minute <= 180; minute += 5 {
		cores := 0.2
		switch {
		case minute == 10: // one busy interval is normal work
			cores = 4
		case minute >= 60:
			cores = 2
		}
		cpu += time.Duration(cores * float64(5*time.Minute))
		if r, high := watch.observe(sample{at: start.Add(time.Duration(minute) * time.Minute), cpu: cpu, goroutines: 54, gc: uint32(minute), allocated: uint64(minute) << 20}); high {
			warned[minute] = r
		}
	}
	if len(warned) != 2 {
		t.Fatalf("warnings=%v", warned)
	}
	first, ok := warned[65]
	if _, repeated := warned[125]; !ok || !repeated {
		t.Fatalf("warnings=%v", warned)
	}
	if first.cores != 2 || first.lasted != 10*time.Minute || first.goroutines != 54 || first.gc != 10 || first.allocatedMB != 10 {
		t.Fatalf("report=%+v", first)
	}
}

func TestWatchLogsOneWarningWithCountersOnly(t *testing.T) {
	var out bytes.Buffer
	ctx, cancel := context.WithCancel(context.Background())
	ticks := make(chan time.Time, 8)
	for range cap(ticks) {
		ticks <- time.Time{}
	}
	start, n := time.Now(), 0
	watchSamples(ctx, slog.New(slog.NewTextHandler(&out, nil)), ticks, func() (sample, error) {
		n++
		if n == 6 {
			cancel()
			for len(ticks) > 0 {
				<-ticks
			}
		}
		return sample{at: start.Add(time.Duration(n) * sampleInterval), cpu: time.Duration(n) * 2 * sampleInterval, goroutines: 7}, nil
	})
	if got := strings.Count(out.String(), "level=WARN"); got != 1 || !strings.Contains(out.String(), "cores=2 minutes=10 goroutines=7 gc_cycles=0 allocated_mb=0 heap_mb=0") {
		t.Fatalf("log=%q", out.String())
	}
}

func TestReadSampleCountsOwnCPU(t *testing.T) {
	before, err := readSample()
	if err != nil {
		t.Fatal(err)
	}
	for end := time.Now().Add(200 * time.Millisecond); time.Now().Before(end); {
	}
	after, err := readSample()
	if err != nil || after.cpu-before.cpu < 20*time.Millisecond || after.goroutines < 1 || after.heap == 0 {
		t.Fatalf("before=%+v after=%+v err=%v", before, after, err)
	}
}
