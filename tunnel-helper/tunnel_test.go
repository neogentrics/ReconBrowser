package main

// The tunnel against a stand-in "home" server built from the same library, all in this process:
// the proxy's password, what goes through, and the one thing that matters most, that nothing goes around.

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"testing"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
	"golang.org/x/crypto/curve25519"
)

type pair struct{ private, public [32]byte }

func newPair(t *testing.T) pair {
	t.Helper()
	var p pair
	if _, err := rand.Read(p.private[:]); err != nil {
		t.Fatal(err)
	}
	p.private[0] &= 248
	p.private[31] = (p.private[31] & 127) | 64
	pub, err := curve25519.X25519(p.private[:], curve25519.Basepoint)
	if err != nil {
		t.Fatal(err)
	}
	copy(p.public[:], pub)
	return p
}

func b64(k [32]byte) string { return base64.StdEncoding.EncodeToString(k[:]) }

// home is a server: it answers over the tunnel at 10.77.0.1, on port 80 (a web page) and 8080 (an echo).
type home struct {
	dev  *device.Device
	port int
}

func startHome(t *testing.T, server, client pair) *home {
	t.Helper()
	tun, tnet, err := netstack.CreateNetTUN([]netip.Addr{netip.MustParseAddr("10.77.0.1")}, nil, 1280)
	if err != nil {
		t.Fatal(err)
	}
	dev := device.NewDevice(tun, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	uapi := fmt.Sprintf("private_key=%s\nlisten_port=0\npublic_key=%s\nallowed_ip=10.77.0.2/32\n", hex.EncodeToString(server.private[:]), hex.EncodeToString(client.public[:]))
	if err := dev.IpcSet(uapi); err != nil {
		t.Fatal(err)
	}
	if err := dev.Up(); err != nil {
		t.Fatal(err)
	}
	state, _ := dev.IpcGet()
	port := 0
	for _, line := range strings.Split(state, "\n") {
		if strings.HasPrefix(line, "listen_port=") {
			fmt.Sscanf(line, "listen_port=%d", &port)
		}
	}
	web, err := tnet.ListenTCP(&net.TCPAddr{Port: 80})
	if err != nil {
		t.Fatal(err)
	}
	go http.Serve(web, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "hello from home") }))
	echo, err := tnet.ListenTCP(&net.TCPAddr{Port: 8080})
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		for {
			c, err := echo.Accept()
			if err != nil {
				return
			}
			go func() { defer c.Close(); io.Copy(c, c) }()
		}
	}()
	t.Cleanup(func() { dev.Close() })
	return &home{dev: dev, port: port}
}

func clientConfig(server, client pair, port int, extra string) string {
	return fmt.Sprintf("[Interface]\nPrivateKey = %s\nAddress = 10.77.0.2/32\nDNS = 10.77.0.1\n%s\n[Peer]\nPublicKey = %s\nEndpoint = 127.0.0.1:%d\nAllowedIPs = 0.0.0.0/0, ::/0\n", b64(client.private), extra, b64(server.public), port)
}

type rig struct {
	home      *home
	tunnel    *Tunnel
	proxy     *Proxy
	proxyAddr string
	password  string
}

func newRig(t *testing.T) *rig {
	t.Helper()
	server, client := newPair(t), newPair(t)
	h := startHome(t, server, client)
	cfg, err := ParseConfig(clientConfig(server, client, h.port, ""))
	if err != nil {
		t.Fatal(err)
	}
	tun, err := StartTunnel(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(tun.Close)
	pw := "a-password-for-this-run"
	p := &Proxy{Dialer: tun, User: "recon", Password: pw}
	port, err := p.Start()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Stop)
	return &rig{home: h, tunnel: tun, proxy: p, proxyAddr: fmt.Sprintf("127.0.0.1:%d", port), password: pw}
}

func (r *rig) client(user, pass string) *http.Client {
	u := &url.URL{Scheme: "http", Host: r.proxyAddr}
	if user != "" {
		u.User = url.UserPassword(user, pass)
	}
	return &http.Client{Timeout: 25 * time.Second, Transport: &http.Transport{Proxy: http.ProxyURL(u)}}
}

func TestReachesHomeThroughTheProxy(t *testing.T) {
	r := newRig(t)
	resp, err := r.client("recon", r.password).Get("http://10.77.0.1/")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if string(body) != "hello from home" {
		t.Fatalf("got %q", body)
	}
	// And a CONNECT, which is how every https address arrives.
	c, err := net.Dial("tcp", r.proxyAddr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	auth := base64.StdEncoding.EncodeToString([]byte("recon:" + r.password))
	fmt.Fprintf(c, "CONNECT 10.77.0.1:8080 HTTP/1.1\r\nHost: 10.77.0.1:8080\r\nProxy-Authorization: Basic %s\r\n\r\n", auth)
	buf := make([]byte, 64)
	c.SetReadDeadline(time.Now().Add(25 * time.Second))
	n, _ := c.Read(buf)
	if !strings.HasPrefix(string(buf[:n]), "HTTP/1.1 200") {
		t.Fatalf("CONNECT answered %q", buf[:n])
	}
	fmt.Fprint(c, "ping")
	n, _ = io.ReadFull(c, buf[:4])
	if string(buf[:n]) != "ping" {
		t.Fatalf("echo gave %q", buf[:n])
	}
	if at := r.tunnel.LastHandshake(); at.IsZero() {
		t.Fatal("the server never answered, yet data came back")
	}
}

func TestAskForThePasswordEveryTime(t *testing.T) {
	r := newRig(t)
	for name, c := range map[string]*http.Client{"none": r.client("", ""), "wrong": r.client("recon", "not-it"), "other user": r.client("someone", r.password)} {
		resp, err := c.Get("http://10.77.0.1/")
		if err != nil {
			continue // refused outright is fine too
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusProxyAuthRequired {
			t.Errorf("%s: answered %d, not 407", name, resp.StatusCode)
		}
	}
}

// The one that matters: an address that is not in the tunnel is not reached by another way.
func TestNothingGoesAround(t *testing.T) {
	r := newRig(t)
	canary, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer canary.Close()
	hit := make(chan struct{}, 4)
	go func() {
		for {
			c, err := canary.Accept()
			if err != nil {
				return
			}
			hit <- struct{}{}
			c.Close()
		}
	}()
	target := canary.Addr().String()
	for _, via := range []string{"CONNECT", "GET"} {
		var status string
		if via == "CONNECT" {
			c, _ := net.Dial("tcp", r.proxyAddr)
			auth := base64.StdEncoding.EncodeToString([]byte("recon:" + r.password))
			fmt.Fprintf(c, "CONNECT %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", target, target, auth)
			buf := make([]byte, 64)
			c.SetReadDeadline(time.Now().Add(30 * time.Second))
			n, _ := c.Read(buf)
			status = string(buf[:n])
			c.Close()
			if strings.HasPrefix(status, "HTTP/1.1 200") {
				t.Fatalf("CONNECT to a computer-local address was allowed: %q", status)
			}
		} else if resp, err := r.client("recon", r.password).Get("http://" + target + "/"); err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				t.Fatalf("GET to a computer-local address was allowed")
			}
		}
	}
	select {
	case <-hit:
		t.Fatal("a connection reached this computer's own address: something went around the tunnel")
	case <-time.After(500 * time.Millisecond):
	}
}

func TestStopsWhenTheServerIsGone(t *testing.T) {
	r := newRig(t)
	if resp, err := r.client("recon", r.password).Get("http://10.77.0.1/"); err != nil {
		t.Fatal(err)
	} else {
		resp.Body.Close()
	}
	r.home.dev.Close() // the server disappears
	c := r.client("recon", r.password)
	c.Timeout = 30 * time.Second
	resp, err := c.Get("http://10.77.0.1/")
	if err == nil {
		resp.Body.Close()
		if resp.StatusCode == http.StatusOK {
			t.Fatal("a page came back with the server gone")
		}
	}
}

func TestReadsAConfigAndSaysWhatIsWrong(t *testing.T) {
	a, b := newPair(t), newPair(t)
	good := clientConfig(a, b, 51820, "MTU = 1380\nPostUp = something the helper ignores\n")
	cfg, err := ParseConfig(good)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MTU != 1380 || !cfg.CoversEverything() || cfg.Keepalive != 25 || len(cfg.DNS) != 1 {
		t.Fatalf("read wrongly: %+v", cfg)
	}
	narrow := strings.Replace(good, "0.0.0.0/0, ::/0", "192.168.1.0/24", 1)
	if c, err := ParseConfig(narrow); err != nil || c.CoversEverything() {
		t.Fatal("a server that takes only a home range must not count as taking everything")
	}
	for name, bad := range map[string]string{
		"no key":      strings.Replace(good, "PrivateKey", "Nothing", 1),
		"short key":   strings.Replace(good, b64(b.private), "AAAA", 1),
		"two servers": good + "\n[Peer]\nPublicKey = " + b64(a.public) + "\nEndpoint = 1.2.3.4:5\nAllowedIPs = 0.0.0.0/0\n",
		"no endpoint": strings.Replace(good, "Endpoint", "Nowhere", 1),
		"junk":        "this is not a configuration",
		"bad address": strings.Replace(good, "10.77.0.2/32", "not-an-address", 1),
	} {
		if _, err := ParseConfig(bad); err == nil {
			t.Errorf("%s: accepted", name)
		} else if strings.Contains(err.Error(), b64(b.private)) {
			t.Errorf("%s: the message repeats the key", name)
		}
	}
}
