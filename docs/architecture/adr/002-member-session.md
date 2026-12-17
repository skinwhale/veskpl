# ADR-002 — A member session cookie replaces signed status links

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara had no sessions: members reached `/me` through signed links sent by e-mail, and the site set no cookie. Steam sign-in needs a session; the mock-up shows "Sign in with Steam to track your entries" (screen 06).

**Decision.** One cookie, `__Host-velskins_session`: a random token, stored only as its SHA-256 hash in `member_session`; HttpOnly, Secure, SameSite=Lax, Path=/; rotated at sign-in; absolute lifetime `session.maxAgeDays` and idle timeout `session.idleDays` (settings); CSRF token on every session-authenticated write. It is strictly necessary for a service the visitor requests (signing in), so no consent banner is introduced. The status-link mechanism and its e-mail are removed. No other cookie and no storage identifier is allowed; the privacy gate's allowlist names exactly this cookie.

**Consequences.** `src/server/session/`; middleware resolves the member; `/me` and `/api/me/*` use the session; privacy tests updated; DSR export and erasure include sessions.

**Sources.** TD §17 (sessions: hashed tokens, HttpOnly, Secure, SameSite=Lax) · mock-up 06.
**Open parts.** Whether a cookie notice is needed is a legal matter (PL-OQ-14); the technical position is above.
