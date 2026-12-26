# Degradation and fallback matrix

Status: authoritative. **Every row is testable.** Visitor-facing failure copy lives in the copy layer and follows [`../brand/copy-rules.md`](../brand/copy-rules.md). Alert severities: **P1** act now · **P2** within the hour · **P3** daily digest (the copied alert webhook carries `severity`).

The Valstara matrix's rows for signup, verification, e-mail, Turnstile, the waiting room, backups and the draw are **kept in behaviour** (see `../00-valstara-prelaunch-review.md` §4); the rows below are the Velskins changes and additions.

For the e-mail step and resend, the waiting room runs before Turnstile. An unavailable provider still requires a valid session and CSRF token. Signup checks its flag before consuming a limit. Both routes use the strict per-prefix limit and flag successful fallback work. A missing or rejected token fails the challenge.

## Two properties

- **A member row that reached PostgreSQL is safe.** E-mail, analytics, leaderboard and provider sync are downstream.
- **Nothing on this site is time-critical to a visitor** except the sign-in round trip; everything else may queue.

## The two silent failures (kept)

| Failure | Guard |
|---|---|
| Verification mail stops being delivered | Verification-rate alert on the share of signed-in members who complete the e-mail step (rolling baseline, P1 on a 50 % relative drop with at least 50 sign-ins) and weekly seed tests |
| Referral attribution silently stops | Attribution-health monitor: share of new members with an edge vs the previous seven days (P1 on a 50 % relative drop); CI asserts `/r/{CODE}` → signed state → edge after OpenID, through the rendered landing and a member's `/?ref=` link too, and through the comparison form with and without JavaScript (`test/referral-attribution-rendered.test.mjs`). <!-- FOUNDER-INPUT P-026 --> Expected, not a failure (stand-in P-026): only the landing page (`/`) signs a capture, so a referred visitor who opens another page (such as Partners) and signs in from its header gets no attribution; the fallback is typing the code in the landing page's typed-code field |

## Velskins rows

| Failure | Detection | Fallback | Visitor sees | Alert |
|---|---|---|---|---|
| Steam OpenID unreachable or slow | Callback timeout, `check_authentication` error or malformed direct reply | No session is created. A singleton outage row claims P2 once and P1 once on a failure at or after 15 minutes. The request that claims P2 delivers it or releases its claim before attempting the P1 claim. A verified Steam answer clears the outage. | "We cannot complete this step right now. Try again in a few minutes." (`join.error['error-unavailable']`: E4-01 item 6 sends this failure and the session-store outage to the one `/?join=error-unavailable` state) | P2 (P1 if 15 minutes) |
| OpenID response invalid, replayed or tampered | Verification fails, nonce seen | Rejected, logged without personal data | "We couldn't confirm your Steam sign-in. Please try again." (`join.error['error-failed']`, on `/?join=error-failed`) | P3 |
| Steam Web API unavailable (after E4-03) | Provider error | Sign-in still works; persona shown as "Signed in"; eligibility checks wait and retry (fail closed for entries) | Nothing, or "Signed in" | P3 |
| Session store unavailable (PostgreSQL down) | Connection errors | Pages render signed-out; writes refused honestly: the session lookup raises the outage, so sign-in redirects to `/?join=error-unavailable` and the e-mail step, resend, `/api/me/marketing`, `/api/me/leave` and `/api/dsr/*` answer `unavailable` (503), never `session_required` (`/api/me/giveaway` answers `401 session_required` until E4-08 builds it) | "We cannot complete this step right now. Try again in a few minutes." (`join.error['error-unavailable']`, the state shared with the Steam row above) | P1 |
| Comparison data stale | `checkedOn` older than `comparison.maxAgeDays` | That marketplace is not offered | The remaining marketplaces; Velskins alone if none | P3 (daily) |
| Settings file invalid | Boot validation | The app does not start; the previous release keeps serving | Nothing | P1 (deploy fails) |
| Leaderboard snapshot job fails | Job result | The last good snapshot is served with its time | "Updated {time}" | P2 |
| Export validation fails (E6) | Validator | No file is handed over | Nothing | P1 during the freeze |
| A sending-domain setting is empty (E7-01) | Boot reads `email.transactionalDomain` and `email.broadcastDomain`; boot succeeds with either empty and rejects the two when equal | (a) Transactional empty: maintenance creates no Resend dispatch and runs neither the transactional seed test nor the domain authentication check; `email_send` rows stay queued and verification tokens expire under their own setting; admin health reports the domain as `not_configured`. (b) Broadcast empty: the Brevo provider is still created when its credentials are set, contact sync (gated as today) and erasure's contact deletion keep working, and only broadcast dispatch and the broadcast seed test stop | Nothing (the e-mail step still records the address) | (a) P1 once at maintenance start, in production (`email_transactional_domain_missing`); (b) none |
| `member.dashboard` off while the welcome or weekly e-mail is sent (E7-02, E7-03; QA finding G3-1-D1) | The flag store: each e-mail's one button opens `/me`, which reads `member.dashboard` at request time. From E10-06, `scripts/cutover-check.ts` fails while `signup.enabled` or `email.broadcast` is on and `member.dashboard` is off (D-198 item 3) | The go-live runbook (E10-06) turns `member.dashboard` on before `signup.enabled` and before `email.broadcast`. While it is off, `/me` reads no member data and the e-mails still send unchanged | "Member page unavailable" and "The member page is unavailable right now. Your waitlist place is unchanged." (`memberStatusCopy.disabled`, E5-14) | None at runtime; from E10-06 the failing cutover check stops the go-live |
