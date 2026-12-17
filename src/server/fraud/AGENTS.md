# AGENTS.md — `src/server/fraud`

Module rules. Spec: [`docs/modules/admin.md`](../../../docs/modules/admin.md), [`docs/security/threat-model.md`](../../../docs/security/threat-model.md). Human review required.

1. Signals flag; humans decide. No `disqualified` without a recorded human actor.
2. A full IP is never stored, logged or returned: truncate, then hash with the server-side pepper.
3. Signals keyed by SteamID64 follow OQ-33; no device fingerprinting.
4. Flags never change an attribution after it is written; voiding is an audited admin action.
