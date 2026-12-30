# Module: email

Status: authoritative for the target. Tickets E7-01 … E7-05, E4-07, E4-09.

## Templates

| Template | Sent when | Ticket |
|---|---|---|
| `verification_test` | E-mail step submitted | E7-02 |
| `verification_reminder` | Copied ladder | E7-02 |
| `welcome` | First e-mail verification, including confirmation of an inherited partner application (referral link, how entries work) | E4-02, E7-02 |
| `giveaway_entry_receipt` | Entry accrued | E4-07 |
| `giveaway_winner` | Winner selected | E4-09 |
| Weekly update | Weekly, to verified members with marketing consent | E7-03 |
| Launch announcement | Once, by command, at launch | E7-04 |
| Partner welcome / review | Partner lifecycle | E4-06 |
| Partner digest / announcements | Schedules | E7-05 |

### The three joining e-mails (E7-02)

- **`verification_test` and `verification_reminder`** carry one button, the `/verify?token=…` link; no status link. When the freeze is no further away than a new link's lifetime (7 days), both also name it as the deadline (`emailCopy.confirmBefore`, E6-03).
- **`welcome`** carries, in order: its two paragraphs; the member's four facts from `presentReferralStatus` (status, confirmed referrals, rank, giveaway entries), always; the how-entries block when it applies; the button, always a plain `/me` on the site origin with no token, labelled `emailCopy.status`; and the member's referral link, labelled `emailCopy.referral`, only while `referral.enabled` is on (absent from the HTML and the plain text when off).
- **The how-entries block** (`emailCopy.welcome.giveaway`, worded as design spec §4.7's entries card and footer line) renders only while `giveaway.open` is on **and** `campaign.giveaway1.prizeName` and `campaign.giveaway1.drawAt` are set. It states the prize, the draw date and time (UTC), the join, per-friend (with its maximum) and cap values from `campaign.giveaway1.entries.*`, the eligibility and audited-draw line, and a link to `/giveaway/rules`. The X row (`entries.xShare`) appears only while `giveaway.social_entries` is on (E4-13 removed the Discord row); until E4-08 registers that flag, the reader returns off, and the row follows the flag once it is registered with no further edit. With any condition missing the welcome states no entry value from the settings; the member's own entry count stays among the facts.
- **Flags are read at render time** through `TransactionalTemplateData` (`referralEnabled`, `giveawayOpen`, `socialEntries`), implemented read-only over the flag store in `transactional-template-data.ts`.

### The weekly update (E7-03)

- **Audience and schedule** are unchanged: the weekly campaign job (E8-07, CI-191) queues one `weekly_campaign_update` per verified member with marketing consent per ISO week, on its weekly schedule, and dispatch re-checks suppression and consent. The weekly run pins no leaderboard snapshot (E7-06, D-267): it reads and stores none, takes no leaderboard lock, and its payload is `{ status_token_id }`, plus `period` when the run recorded a note. Rows queued before E7-06 that still carry `snapshot_id` stay valid under the payload check and send; the renderer ignores the field. With no run recorded yet, no earlier window counts as missed; the first run starts the record, and from then on each missed window raises its P2 `weekly_campaign_window_missed`.
- **Content**, in order: its first line; one launch line (ADR-003): `N days until Velskins launches on <date> at <time> UTC.` counted to `launch.at` with the injected clock while it is set, `Velskins is live.` at and after it, and `Velskins launches in <launch.month>.` while `launch.at` is empty, never two dates; the member's own figures: their Giveaway 1 entry count (`ReferralStatus.giveawayEntries`) only while `giveaway.open` is on, then their confirmed referral count, always; the founder note when its run recorded one (E11.8-03, the update's campaign and partner news); the button, a plain `/me` on the site origin with no token, labelled `emailCopy.status`. `status_token_id` only identifies the member.
- **No other member's data** (founder, 2026-12-29, E7-06): no top-10 section, no handle, rank or figure of anyone else. The note heading stays "A note from the founder:" (founder decision 2026-12-29, P-021).
- **Reads** go through `WeeklyTemplateData` (`referralStatus`, `giveawayOpen`), read-only at render time; the dispatcher passes the transactional templates' reader, `createTransactionalTemplateData`, and the `launch` settings.

### The partner digest and announcements (E7-05)

- **Templates** `partner_digest` and `partner_announcement`: broadcasts on the Brevo domain, sent only to an active, unpurged partner with a verified member record who keeps optional programme e-mail on, while their flags (`partners.digest`; `partners.announcements`) and `email.broadcast` are on. They read the same for every partner kind (`creator`, `community`, `vendor`).
- **Copy** is `partnersCopy.email.digest` and `partnersCopy.email.announcement` in `src/copy/partners.ts`, in Velskins voice; an announcement's subject and text come from its file in `src/content/partner-announcements/`, which ships empty. Both name no one and link the dashboard, which opens with Steam sign-in (E4-06).

### The launch announcement (E7-04)

- **Template** `launch_announcement`, a broadcast on Brevo and the broadcast domain, built only in the dispatcher's existing Brevo-and-broadcast branch. Copy is `emailCopy.launch`, the founder's wording (2026-12-29, E7-06): subject “Velskins is open”, preview text “Sign in with the Steam account you joined with.”, body “The Velskins marketplace is live. Sign in with the same Steam account you used for the waitlist.”, button “Open Velskins”. Its one button opens `site.marketplaceUrl`, read at render time, and rendering refuses while it is empty. That button is the only link in any e-mail that leaves the site origin, and it opens only the exact configured `site.marketplaceUrl`; every other link, in this and every other template, stays on the site origin (founder decision 2026-12-26, `test/email-layout.test.ts`).
- **Gates:** `scripts/send-launch-announcement.ts --actor=<name>` queues it; it refuses while `email.launch_announcement` or `email.broadcast` is off or `site.marketplaceUrl` is empty, and writes two `email.launch_announcement_queued` audit rows with its actor: one once those gates pass and before it queues the first row, with no detail, so a run that stops partway is still audited (QA finding G3-1-I2), and a closing one when the run completes, carrying `{ scanned, queued }` as `handoff.final_reminders_queued` does; a run that stops partway leaves only the first row (pre-PR finding R1-N1, D-201). It still prints the scanned and queued counts. The founder decides when to run it.
- **Audience:** verified members (`isVerifiedMember`) with marketing consent who are not suppressed, read in batches of at most 100 and re-checked in the queueing transaction; one row per member under business key `launch:<subscriber id>`, so a re-run queues nothing twice. Dispatch re-checks `email.broadcast`, consent and suppression through the broadcast path.
- **Payload** `{ status_token_id }`: a status token issued when the row is queued, which only identifies the member. The renderer refuses a row without it and does not read it; the e-mail carries no `/me?t=` link and no token.
- **Expiry:** every row expires 7 days after it is queued (founder decision 2026-12-29, P-023); a lapsed row fails as `send_window_expired` and stays dropped: nothing re-sends, re-arms or re-queues it, and a re-run queues nothing under its business key (P-023).
- **Lapse detection** (D-199 item 1, QA finding G3-1-I1, [fallbacks](../architecture/fallbacks.md)): admin health reports the number of lapsed launch rows as `emailQueue.lapsedLaunchAnnouncements`, beside `queued`. Each maintenance cycle claims at most 1,000 lapsed rows that have not alerted (`email_send.lapse_alerted_at`, migration `0088-launch-announcement-lapse-alert.sql`, whose check allows the claim only on a lapsed launch row) and raises one P2 `launch_announcement_lapsed` through the alert transport, with the newly lapsed and total counts and the time only. A claimed row never alerts again; a failed alert releases its claim, so the next cycle raises it.

Removed: `status_link` (E4-01 removes its only sender, E7-02 the template and its copy; plan E4-01 item 3), `milestone_reached` (E2-03), Subslush announcement (E2-08).

The `email_send` outbox stores reference-only payloads. New rows and changed payloads must omit the retired `tier` key. Historical sends that carry it keep their payload and can still receive state, error and timestamp updates.

## Invariants (kept)

One e-mail per business key; suppression re-checked at dispatch; no tracking pixels; no remote images; unsubscribe header; sender names and domains from settings (`email.*`); provider adapters only through `src/server/email/providers/` (PL-OQ-16).

## Layout, senders and domains (E7-01)

- **Sending domains** are the settings `email.transactionalDomain` (Resend; `mail.velskins.com`) and `email.broadcastDomain` (Brevo; `news.velskins.com`) in `config/campaign.json`, never environment variables. Boot rejects a value that is not lowercase and the two when equal, and succeeds with either empty. Brevo is configured when `BREVO_API_KEY` or `BREVO_LIST_ID` is set, and then both are required.
- **Empty domain** ([fallbacks](../architecture/fallbacks.md)): an empty transactional domain registers no Resend provider, so its rows stay queued; maintenance skips the transactional seed test and the domain authentication check and raises one P1 (`email_transactional_domain_missing`) at start in production; admin health's `domainAuthentication` entry reads `domain: null`, `state: 'not_configured'` and `not_configured` for each record. An empty broadcast domain keeps the Brevo provider for contact sync and erasure's contact deletion; only broadcast dispatch and the broadcast seed test stop (`canBroadcast` in `providers/brevo.ts`, `emailSendingPlan` in `sending-domains.ts`), with no alert.
- **From line**: every template's From is `senderAddress(domain)` in `template-layout.ts`, the `email.fromName` setting at `hello@` on the sending domain.
- **Layout**: one palette from `src/styles/tokens.css` (`EmailTheme.palette`), dark only: no `prefers-color-scheme` block, and `color-scheme` and `supported-color-schemes` read `dark`. Fonts, sizes, spacing, radius, the 600px width and the 44px targets come from the tokens.
- **Footer**: the support address is the `contact.email` setting, shown in the HTML and the plain text only while it is set; then the company line (E5-17), the `company.name` and `company.address` settings joined by a comma (the name alone while the address is empty, nothing while the name is), in both parts; the unsubscribe link always. The registration number (`company.registrationNumber`) is never in an e-mail.

Partner welcomes carry a `status_token_id` reference and render from the partner ID in the unchanged `partner-welcome:<id>` business key. Dispatch supplies the business key and recipient subscriber ID to the renderer. The welcome waits in the queue while `partners.enabled` is off and sends only when that recipient still owns the partner's live code. The send transaction locks the programme flag before the reservation commits and holds it through submission. If dispatch sees a pause at that check, the tentative reservation rolls back and the welcome can start afresh after resumption. A durable marker from an earlier, uncertain submission still binds the envelope and replay window. Old `token_id` references on welcome rows are ignored. Suppression, the send-once key and the queue checks apply as before.
