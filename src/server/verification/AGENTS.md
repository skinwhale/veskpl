# AGENTS.md — `src/server/verification`

Module rules. Spec: [`docs/modules/identity.md`](../../../docs/modules/identity.md). Human review required.

1. Tokens are stored as SHA-256 hashes only, single use, with an expiry; never logged.
2. `GET /verify` is inert; only `POST /verify` confirms. A replayed token returns success.
3. Verifying the e-mail is what makes a signed-in member a verified member; nothing counts the member before it.
4. The copied `src/server/e1-11/` thin path is folded into this module or removed by E4-02 (CI-223); do not add callers to it.
