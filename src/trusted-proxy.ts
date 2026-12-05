import { BlockList, isIP } from "node:net";
import type { IncomingMessage } from "node:http";

export interface TrustedProxyOptions {
  /** Explicit proxy addresses or CIDRs, e.g. "10.0.0.0/8" or "2001:db8::/32". */
  trustedProxies?: readonly string[];
}

function normalizeAddress(address: string): string {
  const value = address.trim();
  const mapped = /^::ffff:(\\d{1,3}(?:\\.\\d{1,3}){3})$/i.exec(value);
  return mapped ? mapped[1] : value;
}

function createTrustedProxyList(entries: readonly string[]): BlockList {
  const list = new BlockList();

  for (const entry of entries) {
    if (typeof entry !== "string" || entry.trim() !== entry || entry.length === 0) {
      throw new Error("invalid trusted proxy entry");
    }

    const parts = entry.split("/");
    if (parts.length > 2) throw new Error("invalid trusted proxy entry");

    const address = normalizeAddress(parts[0]);
    const family = isIP(address);
    if (family === 0) throw new Error("invalid trusted proxy address");

    const maxPrefix = family === 4 ? 32 : 128;
    const prefix = parts.length === 1 ? maxPrefix : Number(parts[1]);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
      throw new Error("invalid trusted proxy CIDR prefix");
    }

    list.addSubnet(address, prefix, family === 4 ? "ipv4" : "ipv6");
  }

  return list;
}

function isTrusted(address: string, list: BlockList): boolean {
  const normalized = normalizeAddress(address);
  const family = isIP(normalized);
  if (family === 0) return false;
  return list.check(normalized, family === 4 ? "ipv4" : "ipv6");
}

/**
 * Resolve the rate-limit identity without trusting client-supplied forwarding
 * headers. X-Forwarded-For is considered only when the TCP peer is trusted.
 * The chain is walked right-to-left, stopping at the first untrusted hop.
 */
export function resolveClientAddress(
  req: IncomingMessage,
  trustedProxyList: BlockList
): string {
  const peer = req.socket.remoteAddress;
  if (!peer) return "unknown";

  if (!isTrusted(peer, trustedProxyList)) return normalizeAddress(peer);

  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded !== "string" || forwarded.length === 0) {
    return normalizeAddress(peer);
  }

  const entries = forwarded.split(",");
  if (entries.length > 20) return normalizeAddress(peer);

  const chain = entries.map((entry) => normalizeAddress(entry.trim()));
  if (chain.some((address) => isIP(address) === 0)) {
    return normalizeAddress(peer);
  }

  let candidate = normalizeAddress(peer);
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    if (!isTrusted(candidate, trustedProxyList)) break;
    candidate = chain[index];
  }

  return candidate;
}

export function createTrustedProxyResolver(options: TrustedProxyOptions = {}) {
  const list = createTrustedProxyList(options.trustedProxies ?? []);
  return (req: IncomingMessage): string => resolveClientAddress(req, list);
}
