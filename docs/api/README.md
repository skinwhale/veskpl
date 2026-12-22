# API surface

Status: authoritative for the **target** routes after the plan. Routes not listed are removed by their E2 ticket.

## Rules that bind every route

1. Validate input with Zod at the boundary; call one server module; shape the response. No SQL and no campaign logic in a route.
2. Public unauthenticated writes verify Turnstile server-side **first**; session-authenticated writes check the session and its CSRF token; token-authenticated writes consume the single-use token first. Every write is rate-limited.
3. No response carries another person's data (the leaderboard's chosen public names excepted, OQ-19), a position that leaks membership, a token, a full IP, or a vendor error body.
4. Errors use the envelope `{ "error": { "code": "<code>", "message": "<copy-layer text>", "requestId": "<id>" } }` and the closed code set below.

Responses use English. A legacy submission field named `language` or the retired `X-Valstara-Language` request header has no effect on the response.

## Closed code set

| Code | HTTP | Meaning |
|---|---|---|
| `invalid_input` | 400 | Failed validation |
| `invalid_email` | 400 | Not a deliverable address shape, or no MX |
| `blocked_domain` | 400 | Disposable-domain blocklist |
| `challenge_failed` | 400 | Turnstile token missing, invalid or replayed |
| `token_invalid` | 400 | Signature, purpose or subject mismatch |
| `token_expired` | 410 | Past its expiry |
| `openid_failed` | 400 | The Steam OpenID response did not verify (forged, replayed, wrong return URL, Steam said invalid) — new, E4-01 |
| `session_required` | 401 | No valid member session for a member route — new, E4-01 |
| `csrf_failed` | 403 | Session write without a valid CSRF token — new, E4-01 |
| `rate_limited` | 429 | Window exceeded; `Retry-After` set |
| `suppressed` | 200 | Address unsubscribed or bounced; no send |
| `unavailable` | 503 | A dependency the route cannot proceed without (PostgreSQL, Steam during sign-in) |
| `internal` | 500 | Everything else; never carries detail |
| `unauthorized` | 401 | Admin credential or TOTP missing or invalid; never says which |

**An unmapped error fails a test.** Adding a code means adding it here in the same change. The three new codes are added by E4-01.

## Public and member routes

| Route | Auth | Purpose | Ticket |
|---|---|---|---|
| `POST /auth/steam/start` | Same-origin form guard (ends any existing session; no Turnstile) | Redirects `303` to Steam with the OpenID request below | E4-01 |
| `GET /auth/steam/callback` | OpenID verification and browser binding | Verifies with Steam, creates the session and redirects `303` to `/me`. E4-02 creates the member at first sign-in. | E4-01, E4-02 |
| `POST /auth/sign-out` | Rate limit, session, then CSRF | Ends the session and redirects `303` to `/me` | E4-01 |
| `POST /api/signup` (the e-mail step) | Session + CSRF + Turnstile | Normalises and stores the e-mail, queues verification; identical response for every address | E4-02 |
| `GET /verify`, `POST /verify` | Token | Inert page; POST confirms; a replay returns success | E4-02 |
| `POST /api/resend-verification` | Session + CSRF + Turnstile | Re-sends within its own limit | E4-02 |
| `GET /me` | Session (signed-out state without) | Member page | E5-14 |
| `POST /api/me/marketing`, `POST /api/me/leave` | Session + CSRF | Marketing consent; leave the waitlist; connected to the member by E4-02 (E4-02 item 4) | E4-01, E4-02, E5-14 |
| `POST /api/me/steam-recheck` | Session + CSRF | A limited member's re-check of the Steam limit; rate-limited per member | E4-03 |
| `POST /api/me/giveaway` | Session + CSRF | X post link and Discord code submissions, granted at once; refused for a member not eligible (PL-OQ-05, PL-OQ-12) | E4-08 |
| `POST /api/discord/interactions` | Discord Ed25519 signature | The bot's command: issues a one-time entry code to the Discord user | E4-08 |
| `GET /r/{CODE}` | — | Signed referral capture, redirect to `/` | E4-05 |
| `GET /api/leaderboard` | — | Public snapshot: rank, public name, count | E4-12 |
| `GET /api/comparison?price=&competitor=` | — | Comparison figures (if E4-11 chooses the API form) | E4-11 |
| `GET /unsubscribe`, `POST /api/unsubscribe` | Token | One-click unsubscribe | kept |
| `GET|POST /partners/apply` | CSRF + Turnstile (no sign-in) | Partner application (the PL-OQ-17 fields) | E4-06 |
| `GET /partners/signup/{token}` | Token, then Steam sign-in | Links an approved partner's Steam account, once | E4-06 |
| `GET|POST /partners/dashboard` | Session (partner) | Partner dashboard | E4-06 |
| `GET /giveaway/rules`, `/giveaway/rules/{version}`, `/rules` | — | Published rules | E5-16 |
| `GET|POST /giveaway/award` | Token | Winner task flow | E4-09 |
| `POST /api/dsr/export`, `POST /api/dsr/delete` | Session + CSRF (or token, as copied) | Data requests incl. Steam data | E4-02 |
| `POST /api/webhooks/{provider}` | Provider signature | E-mail provider events | kept |
| `GET /images/og/{key}.png`, `GET /images/avatar/{id}` | — | Social cards; proxied avatars (E4-03) | E9-02, E4-03 |

Start redirects to `https://steamcommunity.com/openid/login` with exactly `openid.ns=http://specs.openid.net/auth/2.0`, `openid.mode=checkid_setup`, `openid.realm` set to the site origin, `openid.return_to` set to that origin plus `/auth/steam/callback?state=<signed state>`, and `openid.identity` and `openid.claimed_id` both set to `http://specs.openid.net/auth/2.0/identifier_select`.

After the same-origin guard, start and callback check `auth.steam` first and the route's rate limit second. Their failure responses are all `303` redirects with exactly one query parameter.

| Location | Meaning |
|---|---|
| `/?join=error-paused` | Steam sign-in is switched off |
| `/?join=error-rate-limited` | The route's rate limit was exceeded |
| `/?join=error-failed` | `openid_failed` |
| `/?join=error-unavailable` | `unavailable` |

Sign-out returns `429 rate_limited` with `Retry-After` before checking the session. A missing session returns `401 session_required` before the CSRF check. An invalid CSRF token returns `403 csrf_failed`. Until membership routes are wired by E4-02 and E4-08, the three `/api/me/*` POST routes return `401 session_required` without reading or writing member data.

## Admin routes

Credential + TOTP (kept). Members by SteamID64 or e-mail; referrals void/unvoid; partners lifecycle with the new kinds; fraud review; draw; health; source report; CSV export with SteamID64 columns. Removed: trust-ledger, coupon, price and hand-off routes. Tickets E8-01, E4-06, E8-02, E4-09.

## What is not built

A public API; any write into the main platform; any endpoint that returns a member count, position or rank to someone other than that member (the public leaderboard excepted).
