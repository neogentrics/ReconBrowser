'use strict';

/**
 * Which addresses are this computer or the local network. Claude link refuses
 * them, so a web page cannot steer a connected program into a router, a local
 * service or something running here. Has no Electron import.
 */

const net = require('node:net');
const os = require('node:os');

const special = new net.BlockList();
for (const [range, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) special.addSubnet(range, bits, 'ipv4');
for (const [range, bits] of [
  ['::', 96],              // unspecified, loopback and the old IPv4-compatible form
  ['64:ff9b:1::', 48],     // translation inside one network
  ['100::', 64], ['2001:db8::', 32],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]
]) special.addSubnet(range, bits, 'ipv6');

/** The eight 16-bit groups of a valid IPv6 address. */
function groups(address) {
  let text = address.toLowerCase().split('%')[0];
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number);
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const fill = tail === undefined ? [] : Array(8 - left.length - right.length).fill('0');
  return [...left, ...fill, ...right].map(g => parseInt(g, 16));
}

const fourFrom = (high, low) => [high >> 8, high & 255, low >> 8, low & 255].join('.');

/** An IPv4 address carried inside an IPv6 one, or null. */
function embeddedIpv4(address) {
  const g = groups(address);
  const zero = (from, to) => g.slice(from, to).every(v => v === 0);
  if (zero(0, 5) && g[5] === 0xffff) return fourFrom(g[6], g[7]);        // ::ffff:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return fourFrom(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return fourFrom(g[1], g[2]);                      // 6to4
  return null;
}

/** The subnets this computer is on, which may use addresses that look public. */
function localSubnets(interfaces = os.networkInterfaces()) {
  const list = new net.BlockList();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      const [address, bits] = String(entry.cidr || '').split('/');
      const type = net.isIP(address) === 4 ? 'ipv4' : net.isIP(address) === 6 ? 'ipv6' : null;
      // A very short prefix would cover much of the internet (a VPN's default route)
      if (type && Number(bits) >= (type === 'ipv4' ? 8 : 32)) list.addSubnet(address, Number(bits), type);
    }
  }
  return list;
}

/** True for any address that is not an ordinary one out on the internet. */
function isLocalIp(address, subnets = null) {
  const ip = String(address || '').replace(/^\[|\]$/g, '').split('%')[0];
  const family = net.isIP(ip);
  if (!family) return true; // not an address we understand: refuse
  if (family === 6) {
    const inner = embeddedIpv4(ip);
    if (inner) return isLocalIp(inner, subnets);
  }
  const type = family === 4 ? 'ipv4' : 'ipv6';
  return special.check(ip, type) || Boolean(subnets?.check(ip, type));
}

const LOCAL_SUFFIXES = ['localhost', 'local', 'localdomain', 'internal', 'intranet', 'lan', 'home', 'home.arpa'];

/** A host as `new URL(...).hostname` gives it. True when the name alone shows it is local. */
function isLocalHost(hostname, subnets = null) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (net.isIP(host)) return isLocalIp(host, subnets);
  if (!host.includes('.')) return true; // a bare name is looked up on the local network
  return LOCAL_SUFFIXES.some(s => host === s || host.endsWith(`.${s}`));
}

module.exports = { isLocalIp, isLocalHost, localSubnets, embeddedIpv4 };
