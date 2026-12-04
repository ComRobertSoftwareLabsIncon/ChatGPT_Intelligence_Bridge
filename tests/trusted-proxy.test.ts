import test from "node:test";
import assert from "node:assert/strict";
import { createTrustedProxyResolver } from "../src/trusted-proxy.js";
import type { IncomingMessage } from "node:http";

function request(peer: string, forwarded?: string): IncomingMessage {
  return {
    socket: { remoteAddress: peer },
    headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded }
  } as unknown as IncomingMessage;
}

test("ignores X-Forwarded-For when the TCP peer is not trusted", () => {
  const resolve = createTrustedProxyResolver({ trustedProxies: ["192.0.2.0/24"] });
  assert.equal(resolve(request("203.0.113.10", "198.51.100.7")), "203.0.113.10");
});

test("uses the forwarded client address from an explicitly trusted IPv4 proxy", () => {
  const resolve = createTrustedProxyResolver({ trustedProxies: ["127.0.0.1/32"] });
  assert.equal(resolve(request("127.0.0.1", "198.51.100.7")), "198.51.100.7");
});

test("walks a forwarded chain from right to left through trusted proxies", () => {
  const resolve = createTrustedProxyResolver({
    trustedProxies: ["127.0.0.1/32", "10.0.0.0/8"]
  });
  assert.equal(resolve(request("127.0.0.1", "198.51.100.7, 10.2.3.4")), "198.51.100.7");
});

test("stops at the first untrusted proxy in the forwarded chain", () => {
  const resolve = createTrustedProxyResolver({ trustedProxies: ["127.0.0.1/32"] });
  assert.equal(resolve(request("127.0.0.1", "198.51.100.7, 203.0.113.9")), "203.0.113.9");
});

test("falls back to the TCP peer when X-Forwarded-For is malformed", () => {
  const resolve = createTrustedProxyResolver({ trustedProxies: ["127.0.0.1"] });
  assert.equal(resolve(request("127.0.0.1", "198.51.100.7, not-an-ip")), "127.0.0.1");
});

test("falls back when the forwarded chain exceeds the hop limit", () => {
  const resolve = createTrustedProxyResolver({ trustedProxies: ["127.0.0.1"] });
  assert.equal(resolve(request("127.0.0.1", Array(21).fill("198.51.100.7").join(", "))), "127.0.0.1");
});

test("supports IPv6 proxy CIDRs and IPv4-mapped socket addresses", () => {
  const resolve = createTrustedProxyResolver({ trustedProxies: ["2001:db8:abcd::/48", "127.0.0.1/32"] });
  assert.equal(resolve(request("2001:db8:abcd::5", "198.51.100.8")), "198.51.100.8");
  assert.equal(resolve(request("::ffff:127.0.0.1", "198.51.100.9")), "198.51.100.9");
});

test("rejects invalid trusted proxy configuration", () => {
  assert.throws(() => createTrustedProxyResolver({ trustedProxies: ["not-an-ip"] }));
  assert.throws(() => createTrustedProxyResolver({ trustedProxies: ["192.0.2.1/33"] }));
});
