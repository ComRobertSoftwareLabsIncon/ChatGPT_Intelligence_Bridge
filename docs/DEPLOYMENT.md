# CIB deployment contract

This document defines the portable container contract for the ChatGPT Intelligence
Bridge. It does not select a hosting vendor or deploy the service.

## Runtime

- OCI-compatible container built from the repository's `Dockerfile`.
- Node.js 22 runtime.
- Container listens on `PORT` (defaults to `3000`).
- Start command: `node dist/server.js`.
- Health check: `GET /health`.
- Bridge endpoint: `POST /v1/bridge`.
- The hosting platform must terminate HTTPS before public traffic reaches the service.

## Required environment

Configure these values in the hosting platform's secret/environment settings:

| Variable | Required | Purpose |
| --- | --- | --- |
| `BRIDGE_TOKEN` | Yes | High-entropy bearer token used by the iPhone Shortcut |
| `OPENAI_API_KEY` | Only when cloud fallback is enabled | Server-side OpenAI API credential |
| `PORT` | No | Port supplied by the host; defaults to 3000 |
| `OPENAI_MODEL` | No | Overrides the code's default model identifier |

Never put either secret in the image, repository, build arguments, client-side configuration,
Shortcut URL, or logs. `BRIDGE_TOKEN` and `OPENAI_API_KEY` are separate credentials.

## Safe initial deployment profile

1. Use one service instance while the default in-memory rate limiter is active.
2. Keep the service private until HTTPS, secrets, and proxy identity are configured.
3. Set platform request/body limits and concurrency limits at the edge.
4. Confirm `GET /health` succeeds over the platform's HTTPS URL.
5. Send a local-only test request before enabling cloud fallback.
6. Enable cloud fallback only after the server-side API key and model access are verified.

Do not scale to multiple instances until a shared `AtomicRateLimitStore` implementation is
injected through `createSharedRateLimiter`. The store must provide an atomic increment and
first-write expiry across every instance. The repository intentionally does not select a
storage vendor.

## Reverse-proxy identity

The server ignores `X-Forwarded-For` unless the direct TCP peer matches the configured
`trustedProxies` IP/CIDR allow-list. Obtain the exact proxy egress addresses from the chosen
hosting provider's current documentation before setting this option. Do not guess, use
client-controlled ranges, or trust all forwarded headers.

A hosting platform that hides its proxy addresses may require a different provider-supported
client-IP mechanism or an edge rate limiter. Until that is resolved, the in-process limiter
may see all requests as coming from the same proxy address.

## Not yet production-certified

The container definition makes builds portable; it does not itself complete production
security review. Before public release, validate the chosen provider's HTTPS termination,
proxy behavior, request/concurrency limits, secret handling, log retention, health checks,
and rate-limit behavior. A successful CI run is not a penetration test.
