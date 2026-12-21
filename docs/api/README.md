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
| `POST /auth/steam/start` | Turnstile not required (no data written); rate-limited | Builds the OpenID request with signed `state` (carries referral capture), redirects to Steam | E4-01 |
| `GET /auth/steam/callback` | OpenID verification | Verifies with Steam, creates the session, redirects to `/` or `/me`; creates the member at a SteamID64's first sign-in from E4-02 on (E4-01 items 1 and 2, E4-02 item 3) | E4-01, E4-02 |
| `POST /auth/sign-out` | Session + CSRF | Ends the session | E4-01 |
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

## Admin routes

Credential + TOTP (kept). Members by SteamID64 or e-mail; referrals void/unvoid; partners lifecycle with the new kinds; fraud review; draw; health; source report; CSV export with SteamID64 columns. Removed: trust-ledger, coupon, price and hand-off routes. Tickets E8-01, E4-06, E8-02, E4-09.

## What is not built

A public API; any write into the main platform; any endpoint that returns a member count, position or rank to someone other than that member (the public leaderboard excepted).
