package main

// The proxy the browser talks to. It listens on this computer only, asks for a password that exists only for this
// run, and sends every connection into the tunnel. There is no other way out: a connection the tunnel cannot make
// fails, and is never made directly.

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

// Dialer is what the proxy sends connections through. In the helper it is the tunnel; in tests, a stand-in.
type Dialer interface {
	DialContext(ctx context.Context, network, address string) (net.Conn, error)
}

// Proxy is an HTTP proxy that answers CONNECT (what every https address uses) and plain http addresses.
type Proxy struct {
	Dialer   Dialer
	User     string
	Password string

	mu        sync.Mutex
	listener  net.Listener
	server    *http.Server
	transport *http.Transport
}

func (p *Proxy) authorised(r *http.Request) bool {
	header := r.Header.Get("Proxy-Authorization")
	scheme, encoded, ok := strings.Cut(header, " ")
	if !ok || !strings.EqualFold(scheme, "Basic") {
		return false
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return false
	}
	user, pass, ok := strings.Cut(string(raw), ":")
	if !ok {
		return false
	}
	good := subtle.ConstantTimeCompare([]byte(user), []byte(p.User)) & subtle.ConstantTimeCompare([]byte(pass), []byte(p.Password))
	return good == 1
}

var hopByHop = []string{"Connection", "Proxy-Connection", "Keep-Alive", "Proxy-Authenticate", "Proxy-Authorization", "Te", "Trailer", "Transfer-Encoding", "Upgrade"}

// ownAddress is true for an address that means "this computer": inside the tunnel it can only be a mistake, and it
// must never be answered by the computer the browser is on.
func ownAddress(hostport string) bool {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = hostport
	}
	host = strings.Trim(strings.ToLower(host), "[]")
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return true
	}
	if ip, err := netip.ParseAddr(host); err == nil {
		return ip.Unmap().IsLoopback() || ip.IsUnspecified()
	}
	return false
}

func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !p.authorised(r) {
		w.Header().Set("Proxy-Authenticate", `Basic realm="Recon Browser private tunnel"`)
		http.Error(w, "The private tunnel needs its password.", http.StatusProxyAuthRequired)
		return
	}
	target := r.Host
	if r.Method != http.MethodConnect && r.URL != nil {
		target = r.URL.Host
	}
	if ownAddress(target) {
		http.Error(w, "The private tunnel does not connect to this computer's own address.", http.StatusForbidden)
		return
	}
	if r.Method == http.MethodConnect {
		p.connect(w, r)
		return
	}
	p.forward(w, r)
}

func (p *Proxy) connect(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	upstream, err := p.Dialer.DialContext(ctx, "tcp", r.Host)
	if err != nil {
		http.Error(w, "The tunnel could not reach "+r.Host+".", http.StatusBadGateway)
		return
	}
	hijacker, ok := w.(http.Hijacker)
	if !ok {
		upstream.Close()
		http.Error(w, "not supported", http.StatusInternalServerError)
		return
	}
	client, buffered, err := hijacker.Hijack()
	if err != nil {
		upstream.Close()
		return
	}
	_, _ = client.Write([]byte("HTTP/1.1 200 Connection established\r\n\r\n"))
	var once sync.Once
	closeBoth := func() { once.Do(func() { client.Close(); upstream.Close() }) }
	go func() {
		if buffered != nil && buffered.Reader.Buffered() > 0 {
			_, _ = io.CopyN(upstream, buffered, int64(buffered.Reader.Buffered()))
		}
		_, _ = io.Copy(upstream, client)
		closeBoth()
	}()
	_, _ = io.Copy(client, upstream)
	closeBoth()
}

func (p *Proxy) forward(w http.ResponseWriter, r *http.Request) {
	if r.URL == nil || !r.URL.IsAbs() || r.URL.Scheme != "http" {
		http.Error(w, "This proxy is for the browser.", http.StatusBadRequest)
		return
	}
	out := r.Clone(r.Context())
	out.RequestURI = ""
	for _, h := range hopByHop {
		out.Header.Del(h)
	}
	resp, err := p.transport.RoundTrip(out)
	if err != nil {
		http.Error(w, "The tunnel could not reach "+r.URL.Host+".", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	for _, h := range hopByHop {
		resp.Header.Del(h)
	}
	for k, vs := range resp.Header {
		for _, v := range vs {
			w.Header().Add(k, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

// Start listens on 127.0.0.1 (a free port) and returns the port.
func (p *Proxy) Start() (int, error) {
	if p.Dialer == nil || p.User == "" || p.Password == "" {
		return 0, errors.New("the proxy needs a dialer and a password")
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	p.transport = &http.Transport{
		DialContext:           p.Dialer.DialContext,
		Proxy:                 nil, // never through another proxy
		MaxIdleConnsPerHost:   4,
		IdleConnTimeout:       30 * time.Second,
		ResponseHeaderTimeout: 60 * time.Second,
	}
	p.mu.Lock()
	p.listener = listener
	p.server = &http.Server{Handler: p, ReadHeaderTimeout: 20 * time.Second}
	p.mu.Unlock()
	go func() { _ = p.server.Serve(listener) }()
	return listener.Addr().(*net.TCPAddr).Port, nil
}

// Stop closes the proxy and every connection through it.
func (p *Proxy) Stop() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.server != nil {
		_ = p.server.Close()
	}
	if p.transport != nil {
		p.transport.CloseIdleConnections()
	}
}
