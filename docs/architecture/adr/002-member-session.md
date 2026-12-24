# ADR-002 — A member session cookie replaces signed status links

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara had no sessions: members reached `/me` through signed links sent by e-mail, and the site set no cookie. Steam sign-in needs a session; the mock-up shows "Sign in with Steam to track your entries" (screen 06).

**Decision.** One cookie, `__Host-velskins_session`: a random token, stored only as its SHA-256 hash in `member_session`; HttpOnly, Secure, SameSite=Lax, Path=/; rotated at sign-in; absolute lifetime `session.maxAgeDays` and idle timeout `session.idleDays` (settings); CSRF token on every session-authenticated write. It is strictly necessary for a service the visitor requests (signing in), so no consent banner is introduced. The status-link mechanism and its e-mail are removed. No other cookie and no storage identifier is allowed; the privacy gate's allowlist names exactly this cookie.

**Sign-in binding.** The same cookie carries a fresh 256-bit pre-authentication value for up to 15 minutes. Start ends any previous session first. The middleware's same-origin form guard is start's CSRF control, and `SameSite=Lax` keeps the cookie off a cross-site POST. The callback compares the cookie's SHA-256 hash in constant time against the signed state and issues a fresh session token after verification. The pre-authentication value has no session row. Sign-out checks a per-session CSRF token before ending the session.

**Consequences.** The session module reads the cookie and middleware resolves it for member pages. The landing render receives only the Steam identity and CSRF value from the resolved session. Any request that carries the session cookie bypasses the shared landing caches and gets `private, no-store`. `/me` and `/api/me/*` use the session. Data requests include session records and starting erasure ends the subject's sessions.

**Sources.** TD §17 (sessions: hashed tokens, HttpOnly, Secure, SameSite=Lax) · mock-up 06.
**Open parts.** Whether a cookie notice is needed is a legal matter (PL-OQ-14); the technical position is above.
