package onlineupdate

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

// The app reconciles finished updates every minute for as long as it runs, so
// each round must leave no connection to dockerd behind.
func TestReconciliationReleasesDockerConnections(t *testing.T) {
	// t.TempDir may exceed the Unix socket path limit.
	dir, err := os.MkdirTemp("", "sock")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	listener, err := net.Listen("unix", filepath.Join(dir, "d"))
	if err != nil {
		t.Fatal(err)
	}
	var opened, open atomic.Int64
	server := httptest.NewUnstartedServer(http.NotFoundHandler())
	server.Listener.Close()
	server.Listener = listener
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		switch state {
		case http.StateNew:
			opened.Add(1)
			open.Add(1)
		case http.StateClosed:
			open.Add(-1)
		}
	}
	server.Start()
	t.Cleanup(server.Close)
	original := socket
	socket = listener.Addr().String()
	t.Cleanup(func() { socket = original })

	s := &Service{Root: t.TempDir()}
	d := testDocker()
	job := Job{ID: d.task, Phase: "succeeded"}
	raw, err := json.Marshal(newPlan(d.self, d.target, d.task))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(s.Root, job.ID+".plan"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	const rounds = 25
	for range rounds {
		s.cleanupHelper(context.Background(), job)
	}
	if opened.Load() != rounds {
		t.Fatalf("dockerd saw %d connections, want %d", opened.Load(), rounds)
	}
	for deadline := time.Now().Add(5 * time.Second); open.Load() > 0 && time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
	}
	if n := open.Load(); n != 0 {
		t.Fatalf("%d of %d connections still open", n, rounds)
	}
}
