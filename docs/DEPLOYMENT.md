# Optional CIB server deployment

**The default CIB does not require a server deployment.** The iPhone Shortcut runs the selected on-device model and speaks its result directly through Siri. Do not create a hosting account, configure a domain, or add API credentials for the default workflow.

This document applies only if a future version explicitly enables a remote provider.

## Optional runtime

- OCI-compatible container built from the repository's `Dockerfile`.
- Node.js 22 runtime.
- Container listens on `PORT` (defaults to `3000`).
- Start command: `node dist/server.js`.
- Health check: `GET /health`.
- Bridge endpoint: `POST /v1/bridge`.
- Public traffic requires HTTPS termination.

## Optional environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `BRIDGE_TOKEN` | Yes, for a deployed endpoint | Bearer token for an explicitly configured remote client |
| `OPENAI_API_KEY` | Only if OpenAI fallback is explicitly enabled | Server-side OpenAI API credential |
| `PORT` | No | Port supplied by the host; defaults to `3000` |
| `OPENAI_MODEL` | No | Overrides the code's default model identifier |

Never put secrets in the repository, container image, build arguments, client-side configuration, Shortcut URL, or logs. API usage is billed separately from a ChatGPT subscription.

## Security requirements before any deployment

1. Keep the service private until HTTPS, secrets, and proxy identity are configured.
2. Confirm `GET /health` over the platform's HTTPS URL.
3. Keep the default in-memory rate limiter to one service process, or inject a shared atomic store before scaling.
4. Configure exact trusted proxy IP/CIDR ranges; do not trust arbitrary forwarded headers.
5. Verify provider request limits, concurrency limits, secret handling, and log retention.
6. Test with non-sensitive data before enabling any cloud provider.

No hosting vendor is selected. No live service is deployed. Deployment is not part of the default CIB setup and should not be undertaken unless a concrete feature requires it.
