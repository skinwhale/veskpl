# AGENTS.md — `src/server/email`

Module rules. Spec: [`docs/modules/email.md`](../../../docs/modules/email.md).

1. Vendor SDKs and HTTP only inside `providers/`.
2. One e-mail per business key; suppression is re-checked at dispatch.
3. No tracking pixels, no remote images; unsubscribe header on every marketing send.
4. Sender names and domains from `email.*` settings; copy follows `docs/brand/copy-rules.md` (no forbidden words, the required phrases where the spec says).
5. Never log an address or a token.
