import dns from 'node:dns';
import net from 'node:net';
import { appConfig } from '../config/env';

type DnsLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((part) => Number.parseInt(part, 10));
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isIpv4InCidr(ip: string, network: string, prefixBits: number): boolean {
  const mask = prefixBits === 0 ? 0 : (0xffffffff << (32 - prefixBits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(network) & mask);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  return (
    isIpv4InCidr(ip, '0.0.0.0', 8) || // "this" network
    isIpv4InCidr(ip, '10.0.0.0', 8) || // RFC 1918
    isIpv4InCidr(ip, '100.64.0.0', 10) || // CGNAT RFC 6598
    isIpv4InCidr(ip, '127.0.0.0', 8) || // Loopback
    isIpv4InCidr(ip, '169.254.0.0', 16) || // Link-local & cloud metadata
    isIpv4InCidr(ip, '172.16.0.0', 12) || // RFC 1918
    isIpv4InCidr(ip, '192.0.0.0', 24) || // IETF protocol assignments
    isIpv4InCidr(ip, '192.0.2.0', 24) || // TEST-NET-1
    isIpv4InCidr(ip, '192.168.0.0', 16) || // RFC 1918
    isIpv4InCidr(ip, '198.18.0.0', 15) || // Benchmarking
    isIpv4InCidr(ip, '198.51.100.0', 24) || // TEST-NET-2
    isIpv4InCidr(ip, '203.0.113.0', 24) || // TEST-NET-3
    isIpv4InCidr(ip, '224.0.0.0', 4) || // Multicast
    isIpv4InCidr(ip, '240.0.0.0', 4) // Reserved / broadcast
  );
}

function normalizeIpv6Address(rawIp: string): string {
  const zoneIdx = rawIp.indexOf('%');
  const clean = (zoneIdx !== -1 ? rawIp.slice(0, zoneIdx) : rawIp).toLowerCase();
  return clean.startsWith('[') && clean.endsWith(']') ? clean.slice(1, -1) : clean;
}

/**
 * Returns true if the given IPv4 or IPv6 address belongs to loopback, private,
 * link-local, CGNAT, metadata, or other non-publicly-routable address ranges.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const clean = normalizeIpv6Address(String(rawIp || '').trim());
  if (!clean) return true;

  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (ipVersion === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      // Hex IPv4-mapped form e.g. ::ffff:7f00:1
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0], 16);
        const lo = Number.parseInt(hexParts[1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIpv4(v4);
        }
      }
      return true;
    }
    // Unique local address (fc00::/7 -> fc.. or fd..)
    if (/^f[cd][0-9a-f]{2}:/i.test(clean) || /^f[cd][0-9a-f]{0,2}$/i.test(clean)) {
      return true;
    }
    // Link-local (fe80::/10 -> fe80..febf)
    if (/^fe[89ab][0-9a-f]:/i.test(clean)) {
      return true;
    }
    // Multicast (ff00::/8)
    if (clean.startsWith('ff')) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Validates an outbound URL against SSRF risks (scheme, credentials, internal hostnames,
 * and private/loopback/metadata DNS resolutions).
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: {
    allowPrivate?: boolean;
    dnsLookup?: DnsLookupFn;
  }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid outbound URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not permitted');
  }

  const allowPrivate = options?.allowPrivate ?? appConfig.security.allowPrivateOutboundUrls;
  if (allowPrivate) {
    return parsed;
  }

  const rawHost = parsed.hostname.trim().toLowerCase();
  const hostname =
    rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;

  if (!hostname) {
    throw new Error('Outbound URL hostname is required');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error(`Outbound requests to internal host '${hostname}' are not allowed`);
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Outbound requests to private/reserved IP '${hostname}' are not allowed`);
    }
    return parsed;
  }

  const lookupFn: DnsLookupFn =
    options?.dnsLookup ?? ((host, opts) => dns.promises.lookup(host, opts));

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await lookupFn(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve outbound hostname '${hostname}'`);
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`Hostname '${hostname}' resolved to no addresses`);
  }

  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error(
        `Outbound requests resolving to private/reserved address '${entry.address}' are not allowed`
      );
    }
  }

  return parsed;
}
