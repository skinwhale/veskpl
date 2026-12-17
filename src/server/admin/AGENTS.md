# AGENTS.md — `src/server/admin`

Module rules. Spec: [`docs/modules/admin.md`](../../../docs/modules/admin.md). Human review required.

1. Every route and command requires the admin credential and TOTP (`src/server/admin-auth/`).
2. Every write is audited with its actor; `audit_log` is append-only.
3. Members are looked up by SteamID64 (a string) or e-mail; exports carry SteamID64 as text.
4. Responses never include tokens, full IPs or provider error bodies.
