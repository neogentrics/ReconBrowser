package main

// The tunnel itself: wireguard-go with its own network stack inside this program. It needs no driver and no
// administrator rights, and it changes nothing about the computer's network: only what is sent to the proxy goes in.

import (
	"context"
	"errors"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

// Tunnel is one running tunnel.
type Tunnel struct {
	cfg *Config
	dev *device.Device
	net *netstack.Net
}

// StartTunnel brings the tunnel up. It returns before the server has answered; State says when it has.
func StartTunnel(ctx context.Context, cfg *Config) (*Tunnel, error) {
	endpoint, err := resolveEndpoint(ctx, cfg.Endpoint)
	if err != nil {
		return nil, err
	}
	tun, tnet, err := netstack.CreateNetTUN(cfg.Addresses, cfg.DNS, cfg.MTU)
	if err != nil {
		return nil, err
	}
	dev := device.NewDevice(tun, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	if err := dev.IpcSet(cfg.UAPI(endpoint)); err != nil {
		dev.Close()
		return nil, errors.New("the configuration was not accepted")
	}
	if err := dev.Up(); err != nil {
		dev.Close()
		return nil, errors.New("the tunnel could not start")
	}
	t := &Tunnel{cfg: cfg, dev: dev, net: tnet}
	t.Wake()
	return t, nil
}

// DialContext makes a connection inside the tunnel. A name is looked up inside it too, by the server's resolver.
func (t *Tunnel) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	return t.net.DialContext(ctx, network, address)
}

// Wake sends one small packet so the first handshake starts now instead of with the first page.
func (t *Tunnel) Wake() {
	target := ""
	if len(t.cfg.DNS) > 0 {
		target = netip.AddrPortFrom(t.cfg.DNS[0], 53).String()
	}
	if target == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		c, err := t.net.DialContext(ctx, "udp", target)
		if err != nil {
			return
		}
		defer c.Close()
		// A DNS question for the root: any answer is welcome, none is needed.
		_, _ = c.Write([]byte{0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0x00, 0x01, 0x00, 0x01})
	}()
}

// LastHandshake is when the server last answered, or the zero time if it has not.
func (t *Tunnel) LastHandshake() time.Time {
	state, err := t.dev.IpcGet()
	if err != nil {
		return time.Time{}
	}
	var sec, nsec int64
	for _, line := range strings.Split(state, "\n") {
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		switch key {
		case "last_handshake_time_sec":
			sec, _ = strconv.ParseInt(value, 10, 64)
		case "last_handshake_time_nsec":
			nsec, _ = strconv.ParseInt(value, 10, 64)
		}
	}
	if sec == 0 {
		return time.Time{}
	}
	return time.Unix(sec, nsec)
}

// Close takes the tunnel down.
func (t *Tunnel) Close() { t.dev.Close() }
