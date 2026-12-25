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
| `POST /auth/steam/start` | Same-origin form guard (ends any existing session; no Turnstile) | Redirects `303` to Steam with the OpenID request below. While `referral.enabled` is on, reads `referral_capture`, `referral_code` and `referral_prefill` from the form and carries the accepted capture and the submitted referral in the signed state; off, it carries neither | E4-01, E4-05 |
| `GET /auth/steam/callback` | OpenID verification and browser binding | Creates the member on first sign-in in the nonce and session transaction. In that transaction, while `referral.enabled` is on, writes the first-touch referral edge for a member this sign-in created; a code for an existing member is ignored. Redirects `303` to `/` for signed-in or pending members and `/me` for verified, left or disqualified members. A pending erasure creates no session and redirects to `/?join=error-failed`. | E4-01, E4-02, E4-05 |
| `POST /auth/sign-out` | Rate limit, session, then CSRF | Ends the session and redirects `303` to `/me` | E4-01 |
| `POST /api/signup` (the e-mail step) | Session + CSRF + Turnstile | Waiting room, Turnstile, session, CSRF, flag, IP-prefix limit, member state, then e-mail processing. The flag-off result is paused and uses no rate-limit bucket. Accepted submissions return `200` with the masked pending address, including an address another member verified, which receives no mail. A pending repeat keeps the stored address and changes nothing. Verified members receive the accepted body without `maskedEmail`. `maskedEmail` is the one personal field a public response may carry: on this route only, and only the requester's own masked pending address (`test/e11-05-route-shapes.test.mjs`). Left or disqualified members receive `400 invalid_input`. Those state checks precede parsing or looking up the posted address. | E4-02 |
| `GET /verify`, `POST /verify` | Token | GET renders without confirming. The same-origin page script submits the POST once, with a native button when JavaScript is off. A replay returns success. Invalid or expired cards link to `/#join`. | E4-02 |
| `POST /api/resend-verification` | Session + CSRF + Turnstile | Waiting room, Turnstile, session, CSRF and IP-prefix limit precede the member check. A member with a pending address has a visible member-and-address limit and a silent shared address cap. Left or disqualified members receive the e-mail step's `400 invalid_input` message. Signed-in or verified members with no pending address receive the ordinary accepted answer and use neither address bucket. | E4-02 |
| `GET /me` | Session (signed-out state without) | Member page | E5-14 |
| `POST /api/me/marketing`, `POST /api/me/leave` | Session + CSRF | After CSRF, a session whose SteamID64 has no subscriber row receives the same `401 session_required` answer as a request without a session. The check precedes input validation, flag reads and rate limits, and writes nothing. Leave requires a confirmed e-mail. A signed-in or pending member receives `400 invalid_input` with no changes and can request erasure on `/dsr`. | E4-01, E4-02, E5-14 |
| `POST /api/me/steam-recheck` | Session + CSRF | A limited member's re-check of the Steam limit; rate-limited per member | E4-03 |
| `POST /api/me/giveaway` | Session + CSRF | X post link and Discord code submissions, granted at once; refused for a member not eligible (PL-OQ-05, PL-OQ-12) | E4-08 |
| `POST /api/discord/interactions` | Discord Ed25519 signature | The bot's command: issues a one-time entry code to the Discord user | E4-08 |
| `GET /r/{CODE}` | — | Partner short link. While `partners.enabled` is on, a live partner code (matched without regard to case) redirects `302` to `/?ref=<CODE>`. Any other code, the flag off or PostgreSQL unavailable redirects `302` to `/`. The route signs nothing: while `referral.enabled` is on, the landing page signs the `?ref=` capture and `POST /auth/steam/start` carries it in the signed state. A member's own referral link is `/?ref=<CODE>` itself | E4-05 |
| `GET /api/leaderboard` | — | Public snapshot: rank, public name, count | E4-12 |
| `GET /api/comparison?price=&competitor=` | — | Comparison figures (if E4-11 chooses the API form) | E4-11 |
| `GET /unsubscribe`, `POST /api/unsubscribe` | Token | One-click unsubscribe | kept |
| `GET|POST /partners/apply` | CSRF + Turnstile (no sign-in) | Partner application (the PL-OQ-17 fields) | E4-06 |
| `GET /partners/signup/{token}` | Token, then Steam sign-in | Links an approved partner's Steam account, once | E4-06 |
| `GET|POST /partners/dashboard` | Session (partner) | Partner dashboard | E4-06 |
| `GET /giveaway/rules`, `/giveaway/rules/{version}`, `/rules` | — | Published rules | E5-16 |
| `GET|POST /giveaway/award` | Token | Winner task flow | E4-09 |
| `POST /api/dsr/export`, `POST /api/dsr/delete` | Session + CSRF, or a mailbox link requested with Turnstile | A session acts on its Steam member alone, including data held before e-mail verification. An export includes member-specific resend counters only for the subject who used them. A mailbox link binds the confirmed Steam and e-mail-only records present at issuance. Redemption rechecks each bound record against the primary's address and skips those that are no longer live and verified. Pending addresses confer no mailbox access. Fulfilment purges the primary's own tokens and address. Purged export links receive `400 invalid_input`. A delete link that acts on no subject receives the ordinary `200` pending answer. The surviving owner can request a new link. | E4-02 |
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
| `/?join=error-challenge` | E-mail step or resend `challenge_failed` or `csrf_failed` |
| `/?join=error-rejected` | E-mail step or resend `invalid_input`, `invalid_email` or `blocked_domain` |

For signup and resend, an `Accept` header containing `text/html` selects a native `303`. Accepted, paused and `session_required` answers go to `/`. Rate-limited answers go to `/?join=error-rate-limited` with `Retry-After`. Both `unavailable` and `internal` go to `/?join=error-unavailable`. Other errors use the locations above. Requests without `text/html` receive the route's JSON status and body. Both formats perform the same work.

Sign-out returns `429 rate_limited` with `Retry-After` before checking the session. A missing session returns `401 session_required` before the CSRF check. An invalid CSRF token returns `403 csrf_failed`. `POST /api/me/giveaway` returns `401 session_required` pending E4-08.

## Admin routes

Credential + TOTP (kept). Members by SteamID64 or e-mail; referrals void/unvoid; partners lifecycle with the new kinds; fraud review; draw; health; source report; CSV export with SteamID64 columns. Removed: trust-ledger, coupon, price and hand-off routes. Tickets E8-01, E4-06, E8-02, E4-09.

## What is not built

A public API; any write into the main platform; any endpoint that returns a member count, position or rank to someone other than that member (the public leaderboard excepted).
