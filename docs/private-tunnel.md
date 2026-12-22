# Private tunnel

Recon Browser can send everything it loads through **your own home server**, using a configuration file that WireGuard-compatible servers make (OPNsense, pfSense, a Linux box, a router with WireGuard, and so on). The network you are on then sees only encrypted traffic to your home, and your home server does the looking up and the fetching. "WireGuard" is a registered trademark of Jason A. Donenfeld; this works with its configuration files and is not made by WireGuard.

It is in **Settings, Private tunnel**.

## How it works

A small program, `recon-tunnel`, ships inside the app (no download, no installer, no administrator rights, no driver). It runs the WireGuard protocol inside its own program and opens a proxy on `127.0.0.1` only. The browser sends every request to that proxy and to nothing else. Nothing on the computer's own network settings changes, and other programs are not affected.

```
tab -> proxy on this computer (password made for this run) -> tunnel (encrypted, UDP) -> your server -> the internet / your home network
```

- The proxy is an HTTP CONNECT proxy, so the web site's *name* goes to your server, which looks it up. Names are not looked up on the computer you are using.
- The proxy asks for a password that is made when you connect and is only in memory. Another program or user on the same computer cannot ride into your home network through it.
- The proxy refuses `localhost` and `127.x`, so a page cannot use the tunnel to reach services on the computer it is running on.
- The key reaches the helper on its standard input, never in a file or a command line (other programs can read those).

## What it promises

1. **It fails closed.** Before the helper starts, every session in the browser is set to a proxy that does not exist. The real proxy is put on only after your server has answered, and the block goes back the moment it stops answering (three minutes without an answer), the helper stops, or anything unexpected happens. There is no setting that turns this off. A tunnel that is down means a browser that loads nothing, never a browser that quietly loads the ordinary way.
2. **Only Disconnect lets go.** Pressing Disconnect closes the helper and returns the browser to how it was set before, including any container's own proxy.
3. **Everything goes through it.** Tabs, popups, container tabs, ephemeral tabs and the browser's own requests (filter lists, the update check) follow the same rule. A container's own proxy is paused while the tunnel is on. WebRTC is set to `disable_non_proxied_udp` on every tab, so a call cannot find a way around.
4. **Nothing stays running.** The helper ends with the browser, and if the browser crashes its input closes and the helper ends too.

## What it does not do

- It hides your traffic from the **network you are on**. It does not hide you from the **computer you are using**: a key logger, a screen recorder, the recent-file list and the USB history on a shared PC can all still see what you do.
- It does not hide you from the sites you visit. They see your home's address, as they would at home.
- **Gemini pages** (`gemini://`) are refused while the tunnel is on, because that protocol makes its own direct connection that could not be sent through it. Everything else the browser fetches itself (filter lists, the update check, the voice download) uses the same rule as the tabs.
- A network that blocks all outgoing UDP stops it. Ask your server to listen on UDP 443 (which most networks leave open), or a port you choose.
- Antivirus or program-control software on a locked-down computer may refuse an unsigned program run from a USB drive. The tunnel then says it could not start, and the browser stays as it was.

## Your keys

The configuration is held in memory while you are connected. If you choose **Save it on this computer, locked with a passphrase**, it is written to `private-tunnel.sealed` in the browser's data folder (next to the program for the portable copy) as scrypt + ChaCha20-Poly1305. The key store of Windows is deliberately not used: it belongs to one Windows account on one computer, and would not open on the next PC. A passphrase goes with you.

Use a **separate WireGuard peer for this browser**, with its own address, limited to what you need, so that you can cancel it from home if the USB drive is lost.

## Setting up the server (OPNsense example)

1. Make a new key pair on a computer you trust (not the one you will use away from home).
2. WireGuard plugin: add a new peer with its own tunnel address (one /32, for example `10.77.0.2/32`), its own name (for example `browser-usb`), and *Allowed IPs* of just that /32.
3. Firewall rules on the WireGuard interface for that peer only: allow it to the internet (with outbound NAT for that tunnel network, since everything goes home) and to just the machines you want at home.
4. Give the peer your home DNS resolver's address as `DNS`, so that home names work.
5. Optional: let the server listen on UDP 443, and use a dynamic-DNS name as the endpoint.
6. Export the peer as a `.conf` and paste it into Settings, Private tunnel (or choose the file). To cancel it, delete the peer.

The configuration should have `AllowedIPs = 0.0.0.0/0` (everything goes home). A narrower list is accepted, and the page says so: addresses outside it are blocked, not sent the ordinary way.

## For developers

- `tunnel-helper/` is a Go module (WireGuard's `wireguard-go` and its user-space network stack). `node scripts/build-tunnel.mjs` builds it for this computer (`--os win|mac|linux` for both processors, `--all` for all six, `--fake` for the test home server). `npm start` builds it if Go is installed; the packaging scripts build it for the system they package and include it as a resource (`resources/tunnel/`).
- `src/main/tunnel/manager.js` is the rule keeper (and the thing to read first); `wiring.js` connects it to sessions, the login event and the settings page.
- Tests: `tests/tunnel-manager.test.mjs` (the rules, with a stand-in helper), `tests/tunnel-helper.test.mjs` (the real helper against `fakehome`), `tunnel-helper/tunnel_test.go`, and a check in `tests/packaged/launch.mjs` that drives the packaged app.
- Licences of what the helper contains are in `THIRD_PARTY_NOTICES.md`.
