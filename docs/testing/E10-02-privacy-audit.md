# E10-02 — Privacy and third-party audit

Status: the audit record for E10-02 (plan Epic E10, founder decision D-276 of 2026-12-30). It records what the crawls prove, the flag state each covers, the personal data the site holds against its documented retention, and the findings handed on. It contains no legal assessment (Scope out).

## Goal and result

The site sets one cookie (the member session, [ADR-002](../architecture/adr/002-member-session.md)), stores nothing in the browser, and makes no third-party request beyond Cloudflare Turnstile on protected forms and the Steam redirect the visitor starts.

**Result:** the crawls found no cookie set or read in the browser, no `Set-Cookie` on any page or subresource, no `localStorage` or `sessionStorage` key or access on the site's origin, and no request to another origin except `challenges.cloudflare.com`, only on pages that render a protected form, with the test site key. Only the sign-in start, the Steam callback and the sign-out answer with `Set-Cookie`, and each sets only `__Host-velskins_session` (HttpOnly, Secure, SameSite=Lax, Path=/). No allowlist widened. `scripts/ci/privacy-allowlist.json` was narrowed: its Turnstile entry named three pages that load no Turnstile (`/me`, `/verify`, `/giveaway/award`), and now names only the files that load it, the `JoinBlock` island, `/dsr` and `/partners/apply` (commit `fa47793`).

## The two crawls

Both crawls drive the production build in the pinned Playwright Chromium container. Each request to the site's origin is answered from the app server, and every other origin is refused and recorded. An init script instruments `document.cookie`, every `Storage` method, key enumeration and direct property reads on both storage areas. Each page is checked for:

- its status (no 5xx; the 404 page for unknown routes);
- the protected-form count it renders;
- the Turnstile token on every protected form;
- no browser cookie;
- no first-party storage key or access;
- Turnstile loaded exactly when a protected form is rendered, and only on `/`, `/verify`, `/me`, `/dsr` and `/partners/apply`;
- no other host;
- the same-origin page-view emitter.

The only storage access allowed is Cloudflare's own `cf.turnstile.u` on `https://challenges.cloudflare.com`, while a protected form is active.

### Crawl 1 — `test/e11-05-page-inventory.test.mjs` (E11-05, unchanged)

**Flag state:** `signup.enabled`, `partners.enabled`, `giveaway.visible` and `giveaway.open` are on (its fixtures seed them). The other flags keep their registry defaults: `auth.steam` is on, and every other flag is off.

**Covers:**

- every path of `test/helpers/page-inventory.mjs` except `/500`;
- the e-mailed token links, valid and invalid (verify, unsubscribe, award status, data request, partner confirmation, partner sign-up);
- two unknown routes;
- the signed-in landing with no e-mail yet (two protected forms);
- `/me` for a session;
- the seeded partner dashboard, signed in and signed out;
- the branded 500 page, served from an unreachable database;
- the seeded partner programme's states (E11.7-15): dashboards, `/me` of each member and friend, verification links and short links.

It also proves the checks fail on a planted storage read, key read and key enumeration.

### Crawl 2 — `test/privacy-crawl.test.mjs` (E10-02, new)

**Flag state:** every flag that changes a rendered page is on: `signup.enabled`, `partners.enabled`, `referral.enabled`, `leaderboard.public`, `giveaway.visible`, `giveaway.open`, `member.dashboard`, `comparison.enabled`, `auth.steam`, `steam.profile`, `giveaway.social_entries` and `payout.figures`. This is the superset of any combination the site opens with. The test asserts that exactly these flags are on.

**The five e-mail flags stay off:** `email.broadcast`, `email.weekly_note`, `email.launch_announcement`, `partners.digest` and `partners.announcements`. They only control sends and render no page (`docs/features/README.md`), so switching them on would change nothing the browser loads. The e-mails' own links are crawled as pages.

**Settings and fixtures each section needs,** as the section suites give them:

- **The sample published rules version, the open-country list and `WAITLIST_LIVE_AT`.** With them, `giveaway.open` opens an entry period (`test/member-page.test.mjs`, `test/helpers/rendered-site.mjs`).
- **The fixture competitors and their default** (`test/landing-comparison.test.mjs`).
- **Two verified leaders and a refreshed snapshot, with `WEEKLY_SEND_UTC`** (`test/leaderboard-rendered-page.test.mjs`, `test/member-leaderboard-final-design-rendered.test.mjs`).
- **The partner dashboard fixtures and the seeded partner programme** (`test/e11-7-15-partner-browser.test.mjs`).
- **For one verified member:** a stored Steam persona and avatar, and an entry-step answer from an open country.

The server works from a temporary directory that links to the repository and overrides only `config/campaign.json`, `config/comparison.json` and `src/content/giveaway-rules`. No file outside the ticket's Files changed.

**Covers:**

- every path of `test/helpers/page-inventory.mjs` except `/500` (see the notes on `/500`);
- the e-mailed token links, valid and invalid;
- two unknown routes;
- the signed-in landing with no e-mail yet;
- the landing and `/me` for a verified member;
- the seeded partner dashboard, signed in and signed out;
- the winner's award-status link, after a draw is published (a published draw turns the giveaway card to its drawn state, so it is seeded after the open-entries crawl);
- the seeded partner programme's dashboards as E11.7-15 crawls them (active, second active, standard, paused, invalid link);
- the three session writes. The Steam callback runs through the `steam.profile` gate, with Steam's OpenID check and Web API answered by fixtures on the server.

**Each flag-on section is asserted present,** so the test fails if one stays hidden:

| Flag | Asserted on the page |
|---|---|
| `payout.figures` | The hero's What you keep card and `#comparison` on `/` |
| `comparison.enabled` | The competitor panel inside `#comparison` |
| `giveaway.visible` | `#giveaway` on `/` |
| `giveaway.open` | The open checklist on `/`, and the verified member's checklist |
| `giveaway.social_entries` | The X row on `/` and the X action on the verified member's `/me` |
| `referral.enabled` | The referral card on `/`, the verified member's link on `/` and on `/me` |
| `leaderboard.public` | Both seeded rows in the landing table and on `/leaderboard`, polled from `/api/leaderboard` on the site's origin once the board is in view |
| `partners.enabled` | `#partners` on `/`, the partner cards on `/partners`, the signed-in dashboard's settings form |
| `auth.steam` | The Steam sign-in form in `<main>` on `/` |
| `signup.enabled` | Both signup forms, each with its Turnstile widget and token, on the signed-in landing |
| `member.dashboard` | The verified member view on `/me` |
| `steam.profile` | On `/me`: the stored persona, and every avatar (header and card) is `/images/avatar/{hash}`, decodes, and was fetched from the site's own origin with `200 image/jpeg`; no request reached a Steam host |

The crawl also proves its own checks fail on four planted probes on `/privacy`: a local-storage length read, a session-storage read, a `document.cookie` read, and a request to a third-party host. Switching `giveaway.social_entries` off after seeding (a local mutation, reverted) fails the crawl on the X row.

### Notes on coverage

- `/500` has no URL of its own. E11-05 crawls it where it is served, as the answer to a render whose database is unreachable. A server with no database reads no flag, so that page has no flag-on state; crawl 1 covers it.
- The Steam redirect is never followed: the crawl refuses every request to another origin, and the sign-in start is checked as a server response (`303` to `https://steamcommunity.com/openid/login`), so the redirect is only ever user-started.
- Both crawls answer the browser from the app over plain HTTP. The browser therefore drops a `Secure` cookie, so crawl 2 also records every `Set-Cookie` header the app sends and requires none.

## Results

The runs on 2026-12-30, on the branch:

| Check | Result |
|---|---|
| `test/privacy-crawl.test.mjs` | Pass. Every page clean, every section present, every probe refused |
| `test/privacy-cookies.test.mjs` | Pass. Every rendered page leaves cookies alone; only the three auth writes set the session cookie |
| `test/e11-05-page-inventory.test.mjs` | Pass (unchanged; both its crawls) |

## Personal data against retention

The tables that hold personal data, from the migrated schema, against the retention that `docs/data/model.md` "Retention" and `docs/security/threat-model.md` §4 state. "Not stated" means neither document gives a retention period for that data.

| Table (personal data) | Retention stated | Where |
|---|---|---|
| `subscriber`: SteamID64, e-mail, status, consent, UTM, referral fields | Membership; unverified addresses by the copied expiry ladder; Steam-only members until they give an e-mail, leave or are erased; everything after launch per PL-OQ-15 (d) | Model "Retention", threat model §4 |
| `subscriber`: Steam persona, avatar reference, bans, limited flag; `steam_avatar` | Membership, refreshed every `steam.profileRefreshHours`; the avatar row only while a current member holds it | Model "Retention", threat model §4 |
| `member_session` | Until the idle or absolute expiry; hourly purge | Model "Retention", threat model §4 |
| `openid_nonce` | The replay window; hourly purge | Model "Retention" |
| `giveaway_social_entry` (X post link) | Membership; at the latest with the post-launch deletion | Model "Retention" |
| `giveaway_entry_country` | Membership; at the latest with the post-launch deletion | Model "Retention" |
| `giveaway_entry_review`, `giveaway_winner_check`, `giveaway_activity_list`, `giveaway_x_post_check` | Kept at erasure; at the latest with the post-launch deletion | Model "Retention" |
| `giveaway_draw_pseudonym` | With the draw record; kept after erasure | Threat model §4 |
| `subscriber.signup_ip_prefix_hash`, `rate_limit_bucket`, `partner_form_intake.ip_prefix_hash` (truncated, hashed IP prefixes) | "Copied retention": no period is named | Threat model §4 |
| `partner` application fields | "Copied purge for rejected": no period is named; the `partner_application_purge` job runs | Threat model §4 |
| `verification_token` (hashed; verify, status, unsubscribe, data request, partner links) | Not stated (each token has an `expires_at`; when expired or consumed rows are deleted is not stated) | — |
| `referral_edge`, `referral_code` | Not stated (exported per PL-OQ-09; covered only by the post-launch deletion) | — |
| `giveaway_entry`, `giveaway_draw_snapshot_row`, `giveaway_draw_selection`, `giveaway_award`, `giveaway_award_candidate`, `top_twenty_review` | Not stated (except the pseudonyms above) | — |
| `fraud_flag` | Not stated | — |
| `email_send`, `suppression`, `brevo_contact_sync` | Not stated | — |
| `dsr_erasure`, `erasure_ledger` | Not stated | — |
| `audit_log` (actor, subject ID, detail; append-only) | Not stated | — |
| `partner_signup_link`, `partner_leaderboard_rank`, `leaderboard_snapshot` (public names) | Not stated (the leaderboard snapshot has a purge job) | — |

`docs/security/threat-model.md` §4 already says that retention after launch is a founder and legal decision (PL-OQ-15).

## Findings and follow-ups

1. **Finding for the tech lead: retention periods missing from the documents.** `docs/data/model.md` "Retention" and `docs/security/threat-model.md` §4 give no retention period for the rows marked "Not stated" above. The hashed IP prefixes and rejected partner applications say only "copied retention" or "copied purge", and name no period. Every such row is covered by the post-launch deletion (PL-OQ-15 (d)), but nothing states how long it is kept before launch or after erasure. E10-02 changes neither document; its Files do not include them. The tech lead decides who records them.
2. **Observation for E10-05: a Valstara host name in E11-05.** `test/e11-05-page-inventory.test.mjs` serves its crawl from the page origin `http://valstara.test` (lines 351, 464 and 694). It is a name only and never resolves, but it is a Valstara leftover (`AGENTS.md` §2 rule 5). E10-02 leaves that test unchanged, as D-276 directs; the new crawl uses `velskins.test`.
3. **Follow-up for E10-06: check the live site after the flags are switched on.** Both crawls run against the build, not production. The E10-06 runbook should run `infra/cloudflare/assert-live-privacy.mjs` against `velskins.com` after the go-live flags are switched on in production, so the live edge, with the real Turnstile keys and Cloudflare's own injections, is checked in the state the site opens with.
