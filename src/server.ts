import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createTrustedProxyResolver } from "./trusted-proxy.js";
import type { IncomingMessage, Server } from "node:http";
import { handleBridge } from "./bridge.js";
import { createRateLimiter, type RateLimiter } from "./rate-limit.js";
import { parseBridgeRequest, RequestValidationError } from "./validation.js";

const MAX_BODY_BYTES = 64 * 1024;
type BridgeHandler = typeof handleBridge;

export interface BridgeServerOptions {
  token?: string;
  rateLimit?: number;
  rateWindowMs?: number;
  maxRateLimitKeys?: number;
  rateLimiter?: RateLimiter;
  trustedProxies?: readonly string[];
  handler?: BridgeHandler;
}

function isAuthorized(header: string | undefined, expectedToken: string | undefined): boolean {
  if (!expectedToken || !header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const target = Buffer.from(expectedToken);
  return supplied.length === target.length && timingSafeEqual(supplied, target);
}

function clientKey(req: IncomingMessage): string {
  // Deliberately use the socket address. Do not trust forwarded headers unless a
  // separately configured trusted-proxy boundary has validated them.
  return req.socket.remoteAddress || "unknown";
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > MAX_BODY_BYTES) throw new RequestValidationError("payload too large");
    chunks.push(part);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new RequestValidationError("invalid JSON");
  }
}

export function createBridgeServer(options: BridgeServerOptions = {}): Server {
  const token = options.token ?? process.env.BRIDGE_TOKEN;
  const limiter = options.rateLimiter ?? createRateLimiter({
    limit: options.rateLimit ?? 60,
    windowMs: options.rateWindowMs ?? 60_000,
    maxKeys: options.maxRateLimitKeys ?? 10_000
  });
  const handler = options.handler ?? handleBridge;
  const resolveClientAddress = createTrustedProxyResolver({ trustedProxies: options.trustedProxies });

  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200).end(JSON.stringify({ ok: true, service: "chatgpt-intelligence-bridge" }));
      return;
    }

    if (req.method !== "POST" || req.url !== "/v1/bridge") {
      res.writeHead(404).end(JSON.stringify({ ok: false, error: "Not found" }));
      return;
    }

    let rate: Awaited<ReturnType<RateLimiter["check"]>>;
    try {
      rate = await limiter.check(resolveClientAddress(req));
    } catch (error) {
      console.error(JSON.stringify({
        event: "rate_limiter_error",
        error_type: error instanceof Error ? error.name : "UnknownError"
      }));
      res.writeHead(503).end(JSON.stringify({ ok: false, error: "Service temporarily unavailable" }));
      return;
    }

    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.writeHead(429).end(JSON.stringify({ ok: false, error: "Too many requests" }));
      return;
    }

    if (!isAuthorized(req.headers.authorization, token)) {
      res.writeHead(401).end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }

    const contentType = req.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();
    if (contentType !== "application/json") {
      res.writeHead(415).end(JSON.stringify({ ok: false, error: "Content-Type must be application/json" }));
      return;
    }

    try {
      const body = parseBridgeRequest(await readJsonBody(req));
      const result = await handler(body);
      res.writeHead(200).end(JSON.stringify(result));
    } catch (error) {
      if (error instanceof RequestValidationError) {
        const status = error.message === "payload too large" ? 413 : 400;
        res.writeHead(status).end(JSON.stringify({ ok: false, error: error.message }));
        return;
      }

      console.error(JSON.stringify({
        event: "bridge_error",
        error_type: error instanceof Error ? error.name : "UnknownError"
      }));
      res.writeHead(502).end(JSON.stringify({ ok: false, error: "Bridge request failed" }));
    }
  });

  // Bound slow header/body delivery at the HTTP server boundary.
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

const isDirectExecution = process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const port = Number(process.env.PORT || 3000);
  const server = createBridgeServer();
  server.listen(port, () => console.log(`ChatGPT Intelligence Bridge listening on port ${port}`));
}
