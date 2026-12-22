package main

// Reads a WireGuard-compatible configuration file (the "wg-quick" text format that WireGuard itself writes) and turns
// it into what the wireguard-go library is configured with. Nothing here touches the network except the one lookup of
// the server's name, which has to happen before any tunnel exists.

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"time"
)

// Config is one tunnel: this computer's address and key, and the one server it talks to.
type Config struct {
	PrivateKey [32]byte
	Addresses  []netip.Addr // this computer's addresses inside the tunnel
	DNS        []netip.Addr // the resolver asked through the tunnel
	MTU        int

	PublicKey    [32]byte
	PresharedKey *[32]byte
	Endpoint     string // host:port, as written
	AllowedIPs   []netip.Prefix
	Keepalive    int
}

func decodeKey(text string) ([32]byte, error) {
	var key [32]byte
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(text))
	if err != nil || len(raw) != 32 {
		return key, errors.New("a key is not 32 bytes in base64")
	}
	copy(key[:], raw)
	return key, nil
}

func splitList(value string) []string {
	var out []string
	for _, part := range strings.Split(value, ",") {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}

// ParseConfig reads the text of a configuration. It says in plain words what is wrong, and never repeats a key.
func ParseConfig(text string) (*Config, error) {
	cfg := &Config{MTU: 1280}
	section := ""
	peers := 0
	haveKey := false
	havePeerKey := false
	scanner := bufio.NewScanner(strings.NewReader(text))
	for scanner.Scan() {
		line := scanner.Text()
		if i := strings.IndexByte(line, '#'); i >= 0 {
			line = line[:i]
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "[") && strings.HasSuffix(line, "]") {
			section = strings.ToLower(strings.TrimSpace(line[1 : len(line)-1]))
			if section == "peer" {
				peers++
			}
			if section != "interface" && section != "peer" {
				return nil, fmt.Errorf("the file has a section called %q, which is not one WireGuard knows", section)
			}
			continue
		}
		name, value, ok := strings.Cut(line, "=")
		if !ok {
			return nil, errors.New("a line in the file is not a setting")
		}
		name = strings.ToLower(strings.TrimSpace(name))
		value = strings.TrimSpace(value)
		var err error
		switch section + "/" + name {
		case "interface/privatekey":
			cfg.PrivateKey, err = decodeKey(value)
			haveKey = err == nil
			if err != nil {
				return nil, errors.New("the PrivateKey is not a WireGuard key")
			}
		case "interface/address":
			for _, item := range splitList(value) {
				prefix, perr := netip.ParsePrefix(item)
				if perr != nil {
					addr, aerr := netip.ParseAddr(item)
					if aerr != nil {
						return nil, fmt.Errorf("the address %q is not an address", item)
					}
					cfg.Addresses = append(cfg.Addresses, addr)
					continue
				}
				cfg.Addresses = append(cfg.Addresses, prefix.Addr())
			}
		case "interface/dns":
			for _, item := range splitList(value) {
				addr, aerr := netip.ParseAddr(item)
				if aerr == nil {
					cfg.DNS = append(cfg.DNS, addr) // search domains in the list are not used
				}
			}
		case "interface/mtu":
			n, merr := strconv.Atoi(value)
			if merr != nil || n < 576 || n > 1500 {
				return nil, errors.New("the MTU is not between 576 and 1500")
			}
			cfg.MTU = n
		case "peer/publickey":
			if peers > 1 {
				return nil, errors.New("the file has more than one [Peer]; this tunnel talks to one server")
			}
			cfg.PublicKey, err = decodeKey(value)
			if err != nil {
				return nil, errors.New("the server's PublicKey is not a WireGuard key")
			}
			havePeerKey = true
		case "peer/presharedkey":
			key, kerr := decodeKey(value)
			if kerr != nil {
				return nil, errors.New("the PresharedKey is not a WireGuard key")
			}
			cfg.PresharedKey = &key
		case "peer/endpoint":
			cfg.Endpoint = value
		case "peer/allowedips":
			for _, item := range splitList(value) {
				prefix, perr := netip.ParsePrefix(item)
				if perr != nil {
					return nil, fmt.Errorf("the allowed address %q is not an address range", item)
				}
				cfg.AllowedIPs = append(cfg.AllowedIPs, prefix)
			}
		case "peer/persistentkeepalive":
			n, kerr := strconv.Atoi(value)
			if kerr != nil || n < 0 || n > 65535 {
				return nil, errors.New("the PersistentKeepalive is not a number of seconds")
			}
			cfg.Keepalive = n
		default:
			// Settings that only matter to a program that changes the computer's own network (Table, PostUp, ...)
			// are not used here and are not an error.
		}
	}
	switch {
	case !haveKey:
		return nil, errors.New("the file has no PrivateKey")
	case len(cfg.Addresses) == 0:
		return nil, errors.New("the file has no Address for this computer")
	case peers == 0 || !havePeerKey:
		return nil, errors.New("the file has no server ([Peer] with a PublicKey)")
	case cfg.Endpoint == "":
		return nil, errors.New("the server has no Endpoint (the address to connect to)")
	case len(cfg.AllowedIPs) == 0:
		return nil, errors.New("the server has no AllowedIPs")
	}
	if cfg.Keepalive == 0 {
		cfg.Keepalive = 25 // a computer behind a firewall needs the tunnel kept open
	}
	return cfg, nil
}

// CoversEverything is true when the server takes all traffic (0.0.0.0/0), which is what this feature is for.
func (c *Config) CoversEverything() bool {
	for _, p := range c.AllowedIPs {
		if p.Bits() == 0 && p.Addr().Is4() {
			return true
		}
	}
	return false
}

// resolveEndpoint turns host:port into ip:port. This is the one lookup made outside the tunnel.
func resolveEndpoint(ctx context.Context, endpoint string) (string, error) {
	host, port, err := net.SplitHostPort(endpoint)
	if err != nil {
		return "", errors.New("the Endpoint is not written host:port")
	}
	if ip, perr := netip.ParseAddr(host); perr == nil {
		return netip.AddrPortFrom(ip, mustPort(port)).String(), nil
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return "", fmt.Errorf("the server's name %q could not be looked up", host)
	}
	return netip.AddrPortFrom(ips[0].Unmap(), mustPort(port)).String(), nil
}

func mustPort(port string) uint16 {
	n, _ := strconv.Atoi(port)
	return uint16(n)
}

// UAPI is the text the wireguard-go library is configured with. `endpoint` is an address, not a name.
func (c *Config) UAPI(endpoint string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "private_key=%s\n", hex.EncodeToString(c.PrivateKey[:]))
	fmt.Fprintf(&b, "public_key=%s\n", hex.EncodeToString(c.PublicKey[:]))
	if c.PresharedKey != nil {
		fmt.Fprintf(&b, "preshared_key=%s\n", hex.EncodeToString(c.PresharedKey[:]))
	}
	fmt.Fprintf(&b, "endpoint=%s\n", endpoint)
	fmt.Fprintf(&b, "persistent_keepalive_interval=%d\n", c.Keepalive)
	for _, p := range c.AllowedIPs {
		fmt.Fprintf(&b, "allowed_ip=%s\n", p)
	}
	return b.String()
}
