# Module: referral

Status: authoritative for the target. Tickets E2-03, E4-04, E4-05, E4-15, E8-01. ADR-005.

## Responsibilities

Referral codes (generation, chosen codes, blocklist), capture from `/r/{CODE}` and typed codes into signed OpenID `state`, attribution edges, confirmation, derived counts, void/unvoid by admin, attribution-health monitoring.

## Invariants

1. Codes match `^[A-HJ-NP-Z2-9]{6,16}$` (generated: 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`); a check constraint enforces it.
2. One edge per referred member (SteamID64), first touch, written once; never updated to another referrer.
3. Self-referral by SteamID64 produces no edge.
4. An edge counts (confirmed) only when the referred member is verified.
5. Counts are derived from edges, never incremented in two places.
6. No cookie and no client-side code takes part in attribution.

## Code format

Member generation uses Node's cryptographic random source and creates 12-character codes. Partner applications and approvals accept 6 to 16 characters from A-H, J-N, P-Z and 2-9, ignore surrounding spaces and store upper-case codes. The partner rules check the format, the blocklist and availability in that order. Alternatives pass all three checks. The format applies with `referral.enabled` on or off.

Migration `0084-referral-code-format.sql` replaces each issued code outside the format with a unique, randomly generated 12-character code and updates the member mirror. It preserves registry owners, active states, creation times and attribution edges. Replaced links stop resolving. Requested partner codes remain application history and must pass the current rules at approval.
The migration takes its locks without waiting and is rerun if a concurrent write holds a conflicting lock.

## Attribution at Steam sign-in (E4-05)

`/r/{CODE}` redirects a live partner code to `/?ref={CODE}` (`src/server/partner/short-link.ts`). The landing signs the `?ref=` code and UTM tags into the `referral_capture` field of the signed-out JoinBlock. While `signup.enabled` and `referral.enabled` are on, the JoinBlock also shows the collapsed typed-code field (`referral_code`), prefilled from `?ref=`, and the hidden `referral_prefill`. The origin render cache stores empty prefill values and binds each request's own. The comparison section's forms (the presets and the price field, with or without JavaScript) GET `/#comparison` and carry the request's `ref`, when it has the prefill's shape (`^[A-Za-z0-9]{4,16}$`, validated with Zod), and its accepted `utm_*` values (`captureUtm`) as hidden fields, so the page they open signs the same capture (`forwardedCaptureQuery` in `src/server/referral/capture.ts`, QA finding G3-1-B1). Those hidden fields are one markup string, `forwardedCaptureInputs`, that the section renders and the origin render cache binds per request: the cache stores a slot where the request's own fields stood, never one visitor's `ref` or `utm_*` values, and refuses to store a landing that still holds any (pre-PR finding R1-B1, `test/referral-attribution-rendered.test.mjs`).

An invite code survives moving between pages (E4-15, founder answer to P-026 of 2026-12-29). The code travels in the site's own links, with no cookie, no browser storage and no client code. When a public page is opened with a `ref` in the registry format (upper-cased, `^[A-HJ-NP-Z2-9]{6,16}$`, `hasCarriedRef`) and `referral.enabled` is on, each of its own links to a public page carries that `ref` and the accepted `utm_*` values. These are `forwardedCaptureQuery` URL-encoded by `carriedLinkQuery`, appended before the link's fragment by `carryLink`. On a page other than the landing, while `auth.steam` is also on, both header Steam forms carry the signed capture of that `ref` and those `utm_*` values (`pageReferralField` in `src/server/cache/render.ts`). The landing keeps its own field (`landingReferralField`) as before. A `ref` outside the registry format, or none, changes nothing on the page, and with `referral.enabled` off no link carries a code. The public pages are `/`, `/partners`, `/partners/apply`, `/leaderboard`, `/privacy`, `/terms`, `/giveaway/draw` and `/giveaway/rules` with its versions (`isCapturePage` in `src/server/referral/capture.ts`). `/me`, admin, the partner dashboard and the e-mail token pages (`/verify`, `/dsr`, `/unsubscribe`, `/giveaway/award`, `/partners/signup`) neither carry nor receive a code. Neither do the prerendered 404 and 500 pages, which are built without a request (E5-01 item 10). Links to other sites never carry one. `pageCapture` in `src/server/cache/render-runtime.ts` works out the link query and the field once per request, from one flag read. The layout, `Button`, `TextLink` and the rules page's link use it. The canonical link, the social cards, the structured data and the sitemap name the page alone, and the page-view event sends the path without its query. A code in a link can only name a referrer: it grants nothing, and first touch stays. A member who already exists gets no new edge.

The origin render cache keeps one stored copy per page and variant, never one per code. It cuts each carried link query out of the body, leaving a slot after the link's `?` or after the `&amp;` that follows the link's own query. It refuses to store a body in which any link still carries a `ref`. Each request fills the slots with its own query, or with nothing, and the header forms with its own signed field, which the layout reports through `Astro.locals.layoutReferralField`. A copy cut from a render that carried no code has no slots, so a request that carries one renders afresh and replaces it (`test/render-cache.test.ts`, `test/layout-shell.test.mjs`).

`POST /auth/steam/start` reads the three fields from its one parsed form. `verifyRef` checks the capture, and `submittedReferral` decides between the signed link and a typed code. An untouched prefill keeps the link, a changed field is a typed code, and a cleared field carries none. The OpenID state keeps the capture's `ref` and `utm` unchanged. It also gains the submitted code and its method (`link` or `code`), upper-cased, when the code matches the registry format. A code outside the format can name no owner, so it is not carried.

The callback writes the edge in its nonce, member and session transaction, on the same connection. It writes only when `createSteamMember` created the member in this call and `referral.enabled` is on. This makes the edge first touch. A later code, or a code arriving for a member who already exists (who has had a session), writes nothing, and the callback logs `{"event":"referral_ignored","reason":"existing_member"}` with no personal data. When two first sign-ins for one SteamID64 race, the unique `subscriber.steam_id64` lets one INSERT create the member, and only that sign-in writes. `uq_referral_edge_referred_id` independently keeps one edge per referred member.

The edge write (`attribute`) accepts a referred member who has not verified yet (`signed_in` or `pending`). It writes nothing for an unknown, inactive or malformed code, an erased referrer or an inactive partner, and nothing is shown. A member is keyed by its unique SteamID64, so a code held by the referred member itself is a self-referral by SteamID64. It writes no edge and raises the `self_referral` fraud flag. Migration `0087-referral-edge-write-once.sql` makes an edge's `referrer_id` and `referred_id` write-once. The only later change is erasure detaching an endpoint to NULL.

With `referral.enabled` off, no new attribution starts or completes. The landing signs no capture and shows no typed field or prefill, no page's header form signs one, and no link carries a code. Start carries no capture and no code. The callback writes no edge, even from a state issued while the flag was on. Existing edges still confirm when the friend becomes a verified member, and counts keep deriving from the confirmed edges. `/r/{CODE}` keeps its answer.

The member's referral link is `https://{site.canonicalHost}/?ref={code}` (`referralLandingUrl` in `src/server/referral/status.ts`). The JoinBlock's Verified state shows it to its own member as a selectable, read-only field while `referral.enabled` is on. The welcome e-mail and `/verify` use the same link.

## Removed

Tiers, milestones, coupons, welcome discounts, retained entitlements, reward gating, access windows (E2-03).

E2-03 keeps the existing confirmed, non-voided edge predicate for `/me` and admin counts. Confirmation and void/unvoid recalculate the cached count while holding the referrer lock. Fresh verification retains its transaction lock while it confirms referrals and accrues giveaway entries. The bounded repair job derives counts from the same edges. From E4-02, confirmation and these counts use `isVerifiedMember` (Steam and e-mail eligibility), so no count includes a row that is not a verified member (E4-02 item 42). E4-05 keeps that condition: an edge written at Steam sign-in stays `attributed` until the friend is a verified member.

When the verification page or the stranded-referral reconciliation job confirms an edge, that caller tracks one `referral_confirmed` event with an empty payload after the transaction commits.

For a confirmed, non-voided edge, erasure can retain credit through `referred_verified_on_detachment`. The write-once `dsr_erasure.verified_member_at_request` records eligibility when erasure begins. Pending erasure removes credit until fulfilment detaches an eligible friend. The E4-02 migration clears legacy detachment flags before recounting stored totals. Leave, erasure begin and detachment recompute the affected referrers' stored counts in their own transactions.
