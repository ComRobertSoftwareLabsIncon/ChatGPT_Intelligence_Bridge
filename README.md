# ChatGPT Intelligence Bridge — v1.0.0

Robert Software Labs  
Runtime: iPhone Apple Shortcuts + HTTPS TypeScript service  
Strategy: Hybrid (on-device model first, ChatGPT API only when needed)  
Output: Siri speaks the final answer

## Platform boundary

Apple Shortcuts does not execute TypeScript directly. The iPhone Shortcut calls this TypeScript service over HTTPS, so the service must run on a Node.js host.

The JSON files in `shortcuts/` are manifests and build instructions, not importable `.shortcut` files. iOS has no supported universal JSON-to-Shortcut importer.

The on-device Qwen / Apple Intelligence step runs inside Shortcuts using a model action exposed by iOS. Only a result beginning with `NEED_CLOUD` triggers the OpenAI API fallback.

## Request flow

1. Siri starts the Shortcut and dictates the request.
2. Shortcuts invokes **Use Model**, selecting Qwen if available or another on-device model exposed by iOS.
3. The model answers locally where possible; when remote information or stronger cloud reasoning is required, it begins with `NEED_CLOUD`.
4. Shortcuts sends `text` and `local_result` to `POST /v1/bridge`.
5. The service returns the local answer or calls OpenAI's Responses API.
6. Shortcuts extracts `spoken_text` and invokes **Speak Text**.

The Bridge does not open the ChatGPT app. It uses the OpenAI API, billed separately from a ChatGPT subscription.

## Project layout

- `src/server.ts`: dependency-free Node.js HTTP service.
- `src/bridge.ts`: local/cloud routing policy.
- `src/openai.ts`: OpenAI Responses API adapter.
- `src/types.ts`: request and response contracts.
- `src/rate-limit.ts`: process-local rate limiter and shared limiter contract.
- `src/shared-rate-limit.ts`: provider-neutral adapter for atomic shared storage.
- `src/trusted-proxy.ts`: explicit trusted-proxy IP/CIDR validation and client address resolution.
- `config/`: bridge, provider and privacy configuration.
- `shortcuts/`: action manifest, local prompt and request example.

## Requirements and deployment

- Node.js 20+
- HTTPS hosting
- `OPENAI_API_KEY` and `BRIDGE_TOKEN` configured as host-side secrets
- Optional `OPENAI_MODEL` and host-provided `PORT`

Run from the repository root:

```bash
npm ci
npm run build
npm start
```

`package-lock.json` is committed and must be kept in sync with `package.json`. Use `npm ci` for clean, repeatable installs in CI and deployments; it installs the exact dependency tree recorded in the lockfile and fails if the manifest and lockfile disagree. Use `npm install` only when intentionally changing dependencies, then commit both `package.json` and the regenerated `package-lock.json` together.

Never commit secrets or place them in Shortcut URLs. Keep `OPENAI_API_KEY` on the server and the separate `BRIDGE_TOKEN` in the Shortcut's Authorization header.

## Build the Shortcut on iPhone

Create a Shortcut named **ChatGPT Intelligence Bridge**:

1. **Dictate Text** → save as `UserRequest`.
2. **Use Model** → select Qwen if available, otherwise an iOS-exposed on-device model; use `shortcuts/local-model-prompt.txt` and save as `LocalResult`.
3. **Get Contents of URL** → POST to `https://YOUR-HOST.example/v1/bridge`, with JSON body keys `text`, `local_result`, and `session_id`; set `Content-Type: application/json` and `Authorization: Bearer YOUR_BRIDGE_TOKEN`.
4. Extract `spoken_text` from the response.
5. **Speak Text** using that value.

Insert Shortcuts variables with the variable picker rather than typing their names as literal strings. Siri confirmations and privacy prompts remain controlled by iOS.

## Behaviour and limitations

- A normal local answer is returned without calling OpenAI.
- Only the `NEED_CLOUD` prefix triggers cloud fallback.
- The service uses `/v1/responses`.
- It does not call private Siri or Apple Intelligence frameworks.
- It cannot bypass iOS permission prompts or privacy indicators.
- Do not send passwords, authentication codes, financial secrets or sensitive personal data to the cloud.
- The server is stateless and does not persist conversation history or log prompt contents.

## Shared rate limiting

The default limiter stores counters in process memory and is suitable only for a single server process. For multiple instances, inject a shared implementation:

- Implement `AtomicRateLimitStore.increment(key, windowMs)`.
- The backend operation must atomically increment the counter and establish the expiry on the first write; return `{ count, resetAt }`, where `resetAt` is an absolute Unix timestamp in milliseconds.
- Do not implement this as separate read, increment and expiry calls: concurrent requests could exceed the configured limit.
- Use the provider-neutral adapter and inject it through `createBridgeServer({ rateLimiter })`.
- The adapter hashes the client key before passing it to storage. The storage provider, credentials, connection lifecycle and availability remain the responsibility of the hosting application.

No Redis, database or other storage vendor is bundled or required. If the shared store fails, the HTTP service returns a generic 503 response; it does not silently fall back to a per-instance limiter.

## Trusted reverse proxies

By default, the service uses the TCP peer address for rate-limit identity and ignores `X-Forwarded-For`. This prevents arbitrary clients from choosing their own rate-limit identity.

If the service is reachable only through a reverse proxy, explicitly configure the proxy's exact IP addresses or CIDR ranges when creating the server:

```ts
const server = createBridgeServer({
  trustedProxies: ["10.20.0.10/32", "2001:db8:1234::/48"]
});
```

Only requests whose direct TCP peer matches this allow-list can use `X-Forwarded-For`. The service walks the forwarded chain from right to left, skipping trusted proxy hops and selecting the first untrusted address. Invalid chains and chains longer than 20 hops fall back to the TCP peer. Do not add client-controlled networks or broad ranges to `trustedProxies`; configure the actual proxy egress addresses and ensure the application is not directly reachable around that proxy.

## Portable container deployment

The repository includes an OCI-compatible multi-stage `Dockerfile` and a deployment contract in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The image runs as the unprivileged Node.js user, contains only the compiled service, and exposes the host-provided `PORT` (default 3000). Its health check calls `/health`.

This keeps the runtime portable across container-capable hosts. No hosting vendor has been selected and no live service has been deployed. Review the deployment contract before connecting a public hostname, especially its single-instance rate-limit and trusted-proxy requirements.

## GitHub Actions runtime assessment

GitHub Actions remains the CIB's CI/build automation environment, not its live HTTPS request server. A workflow-dispatch design would require a separate authentication, request/response, privacy, and retention model. See [docs/GITHUB_ACTIONS_RUNTIME_ASSESSMENT.md](docs/GITHUB_ACTIONS_RUNTIME_ASSESSMENT.md) before considering that alternative.
