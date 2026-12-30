# Threat model and security notes

Status: authoritative for the target. Adapted from the copied Valstara model; Velskins adds Steam identity and sessions. Changes to the paths in §5 need a human review.

## 1. Assets

Members' SteamID64s, Steam personas, verified e-mail addresses and consent records; referral attribution (it becomes commission data on the main platform); Giveaway 1 entries and the draw; partner applications; admin access; the sending reputation of the e-mail domains; the brand's trust (phishing of `velskins.com` lookalikes, BG §2.5).

## 2. Threats and controls

| Threat | Control | Ticket |
|---|---|---|
| Forged or replayed Steam sign-in | `check_authentication` with Steam, claimed-ID format, return-URL match, single-use nonce, signed `state` with expiry | E4-01 |
| Session theft or fixation | `__Host-` cookie, HttpOnly, Secure, SameSite=Lax, hashed token, rotation at sign-in, idle and absolute expiry, sign-out | E4-01 |
| Login CSRF and forwarded Steam callbacks | The middleware rejects cross-site forms before start can end a session. The one cookie carries a 256-bit pre-authentication value. The callback compares its hash against the signed 15-minute state in constant time, then replaces it with a fresh token on success. | E4-01 |
| Referral disclosure through Steam return URL | The site encrypts state (founder decision 2026-12-29, P-013) with AES-256-GCM before HMAC-SHA256 signing. State contains only the accepted referral capture or none, the submitted referral code and method or none, the cookie binding hash, issue time and expiry. Distinct HKDF-SHA256 keys isolate signing and encryption. The callback verifies the signature before decrypting. | E4-01, E4-05 |
| CSRF on member writes | Per-session CSRF token checked on every session-authenticated write | E4-01 |
| Shared caches serving member HTML | The origin sends `private, no-store` and bypasses its shared landing cache for any request carrying the session cookie. The edge cache eligibility rule excludes requests carrying the cookie. | E4-02 |
| Address ownership or resend activity disclosure | The e-mail step stores and masks conflicting pending addresses just like other pending addresses. Queue and dispatch suppress verification for an address verified by another Steam member. Prefix and member-and-address resend limits are visible. The shared address cap is silent and keeps the ordinary accepted answer and deadline. The old partner intake operates only on its own e-mail-only rows. | E4-02 |
| Unintended e-mail confirmation | The verification GET is inert. The page script performs one same-origin confirmation POST. A native button submits when JavaScript is disabled. | E4-02 |
| Data requests crossing account boundaries | A session request acts on its Steam member. Resend counters keyed by a member ID are exported only for that member, even when another member submitted the same address. A mailbox link binds only records that verified the address at issue. Redemption rechecks each bound live subject for the primary's address. A pending address alone confers no authority. Erasing a pending member leaves records keyed by that address intact. | E4-02 |
| Open redirect via `return_to` or `next` | Fixed return URL; internal-path allowlist for post-sign-in redirects | E4-01 |
| Phishing and lookalike domains | Required phrases ("Verify the exact URL: velskins.com", "We will never ask for your Steam API key."); the site never asks for a Steam API key or trade link | E3-04, E5 |
| Bot sign-ups and entry farming | Turnstile on the e-mail step and applications; non-limited Steam account for entries, decided at joining (a member whose Steam check could not run is eligible and is checked in the winner review, E4-03 decision 4); per-identity and per-prefix rate limits; fraud flags; activity check before the draw (OQ-18) | E4-02, E4-07, E8-02 |
| Referral self-dealing | One edge per referred SteamID64, first touch, immutable; self-referral by SteamID64 rejected; linked IP-range flags (OQ-33); humans decide | E4-05, E8-02 |
| Enumeration of members or e-mails | Identical responses for every address; no counts or positions in public responses | E4-02 |
| Admin compromise | Credential + TOTP; audited writes; no tokens in responses. Every admin write (any `/api/admin/` request other than `GET` and `HEAD`, the member lookup included) is limited to 60 per 15 minutes per hashed IP prefix before the credential check, so guessing the credential and code is capped; the 61st answers `429 rate_limited` with `Retry-After`, and a missing client address, missing limiter wiring or a failing bucket store answers `503 unavailable` with nothing run (fail closed). The full IP is never stored, logged or returned | E8-01 |
| Draw manipulation | Seed round committed in advance, snapshot hash, reproducible draw, top-twenty human review. The snapshot hash is the SHA-256 of the public anonymous entry list, so anyone can check the downloaded file against the hash committed before the beacon and recompute the winners | E4-09, E8-05 |
| Re-identification from the public entry list | The list (`GET /giveaway/draw/{draw ID}/entries.csv`, published draws only) holds only the stored entry IDs and one random pseudonym per person per draw: no member ID, SteamID64, e-mail or name, and the pseudonym is never derived from a key or a member's data. Accepted residual risks (D-271 item 2): a first draw and its replacement share entry IDs, so their two lists can be joined and one person's two pseudonyms linked to each other, though not to the person; and the number of entries per pseudonym (1 to the entry cap) is visible, which could, rarely, be matched against the public leaderboard. The privacy notice must say the list is published (P-011) | E8-05 |
| Export leak | Files 0600 in a new 0700 directory outside the repository and the web root, never committed, moved by the founder only, over SSH and the marketplace's owner-only import page, every copy deleted after the import ([runbook](../ops/export-runbook.md)); only the fields documented in [`../data/export-contract.md`](../data/export-contract.md): the two contract files and the site's member, partner-status and referral lines (PL-OQ-09), each a strict schema checked before writing and validated after. No contact details, application answers, avatar, limited-account flag, bans, UTM tags, marketing consent or admin void notes; no member who left or asked to be deleted, and no edge of an erased friend (founder decision 2026-12-29, P-038 to P-044) | E6-02, E6-03 |
| Third-party tracking | Privacy gate: one cookie, zero first-party browser-storage keys, Turnstile on protected forms only, and proxied avatars | E2-08, E4-01, E4-03, E10-02 |
| Secrets in the repository | `.env.example` placeholders only; secret scanning in CI (copied gate) | E1-01, E1-03 |

## 3. Redaction

Logs are structured JSON with a `request_id`. **Redacted:** session, verification, partner and OpenID tokens; `openid.sig` and `openid.assoc_handle`; secrets and API keys (including the Steam Web API key); signatures; full IP addresses; e-mail addresses. SteamID64s are logged only where an admin action needs them, never in request logs.

**Reverse-proxy logs.** The production Caddy (`infra/compose/Caddyfile`) writes every log line through one filtered default logger (`http.log.error` records each failed request), for every site block and every path, including when the upstream fails. A line never carries a request's query string (the path is kept, so a token on `/verify`, `/dsr`, `/unsubscribe`, `/giveaway/award` or `/partners/signup` never reaches a log), the peer or client address (`remote_ip`, `remote_port`, `client_ip`), any request header, among them `Cf-Connecting-Ip`, `X-Forwarded-For` and a `Referer` that can repeat a token URL, or any response header, among them the `Location` of the HTTP-to-HTTPS redirect, which repeats the query. A bare site-level `log` (an access log with no options) writes through the same filtered logger; a site-level `log` with its own output, format or level is a separate logger that the filter does not cover. `test/caddy-log-redaction.test.mjs` runs the pinned image with that Caddyfile against a dead upstream, with and without a bare access log, and finds none of them (E10-08).

## 4. Personal data inventory

| Data | Why | Kept |
|---|---|---|
| SteamID64 | Identity, attribution, export | Membership; exported per PL-OQ-09 |
| Steam persona, avatar | Display, public leaderboard name per OQ-19 | Membership; refreshed; the persona is exported per PL-OQ-09 |
| Limited-account flag | Giveaway eligibility (BG §7.4) | Membership |
| E-mail, consent records | Verification, updates, giveaway contact | Membership; copied expiry for unverified; a verified e-mail is exported per PL-OQ-09, consent records are not |
| Session records | Sign-in | Until expiry |
| Truncated hashed IP prefixes | Rate limits, fraud | Copied retention |
| Partner application fields | Review | Copied purge for rejected |
| Draw pseudonyms | One random pseudonym per person per draw, published with the draw's entry list (E8-05) | With the draw record; kept after erasure, like the snapshot rows; in the member's data copy |

Legal basis, notices and retention after launch are founder and legal decisions (PL-OQ-14, PL-OQ-15).

## 5. Human-review paths

A pull request touching any of these is labelled `human-review-required`: `src/server/steam/`, `src/server/session/`, `src/server/subscriber/`, `src/server/verification/`, `src/server/referral/`, `src/server/partner/`, `src/server/giveaway/`, `src/server/export/`, `src/server/admin/`, `src/server/admin-auth/`, `src/server/fraud/`, `src/server/dsr/`, `src/pages/auth/`, `src/pages/api/admin/`, `src/pages/api/me/`, `src/middleware.ts`, `src/server/db/migrations/`, `scripts/export-*`, `scripts/ci/privacy-allowlist.json`.
