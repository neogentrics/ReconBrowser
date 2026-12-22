// fakehome is a stand-in for the owner's home server, for tests only. It is never shipped.
//
// It runs a WireGuard server in this process, at 10.77.0.1: port 80 answers "hello from home" (and the address the
// request came from), port 8080 echoes. It prints one JSON line, {"conf":"...","port":N}, with a configuration that
// connects to it, then runs until its standard input closes.
package main

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"

	"golang.org/x/crypto/curve25519"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

type pair struct{ private, public [32]byte }

func newPair() pair {
	var p pair
	if _, err := rand.Read(p.private[:]); err != nil {
		panic(err)
	}
	p.private[0] &= 248
	p.private[31] = (p.private[31] & 127) | 64
	pub, err := curve25519.X25519(p.private[:], curve25519.Basepoint)
	if err != nil {
		panic(err)
	}
	copy(p.public[:], pub)
	return p
}

func b64(k [32]byte) string { return base64.StdEncoding.EncodeToString(k[:]) }

func main() {
	server, client := newPair(), newPair()
	tun, tnet, err := netstack.CreateNetTUN([]netip.Addr{netip.MustParseAddr("10.77.0.1")}, nil, 1280)
	if err != nil {
		panic(err)
	}
	dev := device.NewDevice(tun, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	uapi := fmt.Sprintf("private_key=%s\nlisten_port=0\npublic_key=%s\nallowed_ip=10.77.0.2/32\n", hex.EncodeToString(server.private[:]), hex.EncodeToString(client.public[:]))
	if err := dev.IpcSet(uapi); err != nil {
		panic(err)
	}
	if err := dev.Up(); err != nil {
		panic(err)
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
		panic(err)
	}
	go http.Serve(web, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "hello from home (you are %s, you asked for %s)", r.RemoteAddr, r.Host)
	}))
	echo, err := tnet.ListenTCP(&net.TCPAddr{Port: 8080})
	if err != nil {
		panic(err)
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
	conf := fmt.Sprintf("[Interface]\nPrivateKey = %s\nAddress = 10.77.0.2/32\nDNS = 10.77.0.1\n\n[Peer]\nPublicKey = %s\nEndpoint = 127.0.0.1:%d\nAllowedIPs = 0.0.0.0/0, ::/0\n", b64(client.private), b64(server.public), port)
	line, _ := json.Marshal(map[string]any{"conf": conf, "port": port})
	fmt.Println(string(line))
	_, _ = io.Copy(io.Discard, os.Stdin)
	dev.Close()
}
