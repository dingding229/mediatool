package networkproxy

import (
	"crypto/x509"
	"io"
	"media-tool/internal/modules/playback"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPublicClientPTSiteForcesHTTP1EvenAgainstH2Server(t *testing.T) {
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Proto", r.Proto)
		_, _ = io.WriteString(w, "ok")
	}))
	srv.EnableHTTP2 = true
	srv.StartTLS()
	defer srv.Close()

	// Warm up http.DefaultTransport's TLS/HTTP2 state first to reproduce the
	// cloned TLSClientConfig.NextProtos=["h2","http/1.1"] regression.
	_, _ = http.DefaultTransport.RoundTrip(httptest.NewRequest(http.MethodGet, srv.URL, nil))

	client, err := PublicClient(Record{}, "ptsite", playback.Policy{AllowHTTP: true})
	if err != nil {
		t.Fatalf("PublicClient failed: %v", err)
	}
	tr, ok := client.Transport.(*http.Transport)
	if !ok {
		t.Fatalf("expected *http.Transport, got %T", client.Transport)
	}
	if tr.ForceAttemptHTTP2 {
		t.Fatalf("expected ForceAttemptHTTP2=false for ptsite")
	}
	if tr.TLSClientConfig == nil || len(tr.TLSClientConfig.NextProtos) != 1 || tr.TLSClientConfig.NextProtos[0] != "http/1.1" {
		t.Fatalf("expected NextProtos=[http/1.1], got %+v", tr.TLSClientConfig)
	}
	// Dial the local loopback httptest server directly while keeping PublicClient's
	// TLSClientConfig, Protocols, TLSNextProto, and ForceAttemptHTTP2 intact.
	tr.DialContext = (&net.Dialer{}).DialContext
	pool := x509.NewCertPool()
	pool.AddCert(srv.Certificate())
	tr.TLSClientConfig.RootCAs = pool

	resp, err := client.Get(srv.URL)
	if err != nil {
		t.Fatalf("GET against H2-capable TLS server failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", resp.StatusCode)
	}
	if resp.Proto != "HTTP/1.1" {
		t.Fatalf("expected HTTP/1.1, got %s", resp.Proto)
	}
}
