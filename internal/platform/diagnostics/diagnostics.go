// Package diagnostics exposes opt-in runtime profiles on a loopback-only
// listener and reports sustained CPU use of the application process.
package diagnostics

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"runtime/pprof"
	"strconv"
	"sync"
	"time"

	"media-tool/internal/platform/cleanup"
)

const (
	defaultProfileSeconds = 30
	maxProfileSeconds     = 60
)

// ValidateAddress accepts an empty value (disabled) or a literal loopback
// address with a fixed port. Host names are refused because they may resolve
// to a reachable interface.
func ValidateAddress(address string) error {
	if address == "" {
		return nil
	}
	host, port, err := net.SplitHostPort(address)
	if err != nil || (host != "127.0.0.1" && host != "::1") {
		return errors.New("DIAGNOSTICS_ADDR must be empty or 127.0.0.1:port or [::1]:port")
	}
	if n, err := strconv.Atoi(port); err != nil || n < 1 || n > 65535 {
		return errors.New("DIAGNOSTICS_ADDR has an invalid port")
	}
	return nil
}

// Run watches process CPU use and, when address is set, serves profiles until
// ctx ends. Diagnostics must never stop the application, so a listener that
// cannot start is only logged.
func Run(ctx context.Context, address string, logger *slog.Logger) {
	var group sync.WaitGroup
	defer group.Wait()
	group.Go(func() { watchCPU(ctx, logger) })
	if address == "" {
		return
	}
	if err := ValidateAddress(address); err != nil {
		logger.Warn("diagnostics listener disabled", "error", err)
		return
	}
	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", address)
	if err != nil {
		logger.Warn("diagnostics listener unavailable", "error", err)
		return
	}
	logger.Info("diagnostics listener started", "address", listener.Addr().String())
	serve(ctx, listener, logger)
}

func serve(ctx context.Context, listener net.Listener, logger *slog.Logger) {
	server := &http.Server{
		Handler:           handler(),
		BaseContext:       func(net.Listener) context.Context { return ctx },
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      (maxProfileSeconds + 30) * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    8 << 10,
	}
	stop := context.AfterFunc(ctx, func() { cleanup.Close(server, "Diagnostics hold no state; open profile requests end with the process") })
	defer stop()
	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Warn("diagnostics listener stopped", "error", err)
	}
}

// handler deliberately avoids net/http/pprof: importing it registers command
// line, symbol and trace endpoints on the process-wide default mux.
func handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /debug/pprof/profile", cpuProfile)
	mux.HandleFunc("GET /debug/pprof/heap", snapshot("heap"))
	mux.HandleFunc("GET /debug/pprof/goroutine", snapshot("goroutine"))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// A web page that rebinds its host name to loopback still sends that name.
		if !loopbackHost(r.Host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

func loopbackHost(value string) bool {
	host, _, err := net.SplitHostPort(value)
	if err != nil {
		return false
	}
	return host == "127.0.0.1" || host == "::1" || host == "localhost"
}

func cpuProfile(w http.ResponseWriter, r *http.Request) {
	seconds := defaultProfileSeconds
	if raw := r.URL.Query().Get("seconds"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > maxProfileSeconds {
			http.Error(w, "seconds must be 1..60", http.StatusBadRequest)
			return
		}
		seconds = n
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	if err := pprof.StartCPUProfile(w); err != nil {
		http.Error(w, "a CPU profile is already running", http.StatusConflict)
		return
	}
	defer pprof.StopCPUProfile()
	timer := time.NewTimer(time.Duration(seconds) * time.Second)
	defer timer.Stop()
	select {
	case <-timer.C:
	case <-r.Context().Done():
	}
}

// snapshot writes the binary profile, or text with debug=1 (and full stacks
// with debug=2 for goroutines).
func snapshot(name string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		debug := 0
		switch r.URL.Query().Get("debug") {
		case "", "0":
		case "1":
			debug = 1
		case "2":
			debug = 2
		default:
			http.Error(w, "debug must be 0..2", http.StatusBadRequest)
			return
		}
		contentType := "application/octet-stream"
		if debug > 0 {
			contentType = "text/plain; charset=utf-8"
		}
		w.Header().Set("Content-Type", contentType)
		cleanup.Ignore(pprof.Lookup(name).WriteTo(w, debug), "Client disconnected; a diagnostic snapshot has no state to recover")
	}
}
