# GitHub Actions runtime assessment

Status: evaluated; not approved as the production request transport.

## Decision

Keep GitHub Actions responsible for repository automation (CI, tests, builds, security checks, and release preparation). Do not treat a GitHub Actions workflow as the public HTTPS runtime for the iPhone Shortcut.

The CIB currently exposes a synchronous HTTP contract:

- `GET /health`
- `POST /v1/bridge`
- Bearer authentication through `BRIDGE_TOKEN`
- JSON request and response bodies
- A response returned during the same HTTP request

A GitHub-hosted Actions job is an ephemeral workflow execution, not a continuously listening Node.js HTTP service. It cannot directly replace the current endpoint without changing the client protocol and request lifecycle.

## What GitHub can provide

GitHub supports manually or API-triggered workflows through `workflow_dispatch`. The workflow file must exist on the repository's default branch for this event to trigger. The REST endpoint requires an authenticated token with repository Actions write permission. Dispatch inputs are limited to 25 top-level properties and 65,535 characters total.

This can be useful for asynchronous jobs, maintenance tasks, and controlled operator-triggered operations. It is not a drop-in HTTPS endpoint for Siri Shortcuts.

## Security and privacy constraints

The CIB repository is currently public. A workflow-based request/response transport would introduce additional data handling:

- The iPhone would need an authenticated GitHub credential capable of dispatching a workflow and reading its result.
- Request content would be sent to GitHub as workflow input.
- Results would need a retrieval channel (for example, an artifact or job output), with explicit access and retention controls.
- Workflow logs, artifacts, run metadata, and retention settings must be treated as potentially exposed to repository readers unless access controls are proven otherwise.
- A broad or long-lived personal access token embedded in a Shortcut is not an acceptable default credential design.
- Workflow execution is asynchronous and may add startup and polling latency.

Do not send personal prompts, local model output, API credentials, or other private content through the current public repository's workflow inputs, logs, artifacts, or commits.

## Conditions for reconsidering this approach

A GitHub Actions transport may be prototyped only after all of the following are designed and verified:

1. The repository's visibility and access model are explicitly chosen by the owner.
2. The iPhone authentication flow uses a narrowly scoped, revocable credential and does not expose it in exported Shortcut content or logs.
3. Request and response confidentiality is demonstrated end to end.
4. The workflow returns results without publishing prompt or response content to public logs, artifacts, commits, or summaries.
5. Request IDs, timeouts, polling, retries, duplicate dispatches, cancellation, and retention are specified.
6. The user experience is tested from iPhone Shortcuts, including failure and cold-start cases.
7. GitHub Actions usage limits and current billing are checked before enabling regular use.

## Current implementation boundary

- Keep the existing Node.js HTTPS service contract unchanged.
- Keep Docker as the portable deployment format.
- Continue using GitHub Actions for CI and build verification.
- Do not add a workflow that accepts real user prompts until the security and privacy conditions above are satisfied.
- Do not change repository visibility, merge the draft PR, create credentials, or enable a paid service as part of this assessment.

## Official GitHub references

- [REST API: Create a workflow dispatch event](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
- [Triggering a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)
- [GitHub Actions workflow limits](https://docs.github.com/en/actions/reference/limits)
- [GITHUB_TOKEN security model](https://docs.github.com/en/actions/concepts/security/github_token)
