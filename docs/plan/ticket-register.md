# Ticket register — execution order and status

**This file says what runs next and what is finished.** [`development-plan.md`](development-plan.md) says what each ticket builds; this register says in which order the tickets run and which are done. A person or the orchestrator takes **the first row whose Status is `todo` and whose Mode is `auto`**, among the rows whose dependencies are done.

## Rules

1. **Rows are in execution order**, not ID order. Tickets that can run now are listed in milestone order with a gate after each group. **Every blocked ticket is listed in one block after E9 and before the E10 audits** (plan §5): the orchestrator makes a gate wait for every row before it, so a blocked row early in the list would hold up all later work.
2. **Two kinds of row.** A ticket row's ID and Title match a `### <ID> — <Title>` heading in the plan exactly. A gate row (`GATE-<n>`) is a QA gate from plan §6; it audits every ticket row between the previous gate row and itself, and its Epic column is the `{EPICS}` value for `03-integrated-qa.md`.
3. **Status** is `todo`, `done` or `removed` — the only values the orchestrator reads. **Mode** is `auto` (the orchestrator may run it, with the founder approving each step) or `manual` (the founder runs it; the orchestrator stops and says so).
4. **A blocked ticket** is Status `todo`, Mode `manual`, and has a row in the [blocking table](#blocking-table) below; its plan entry says **Status:** blocked. The orchestrator therefore never starts it. The register has no `blocked` status because the orchestrator's parser accepts none (PL-OQ-20, orchestrator OQ-O1).
5. **When an open question is answered**, the tech lead (plan §0 rule 5) — working with the founder, outside the orchestrator, whose own tech-lead session may never change a Mode (velskins-orchestrator V-005) — in one `docs(plan)` change: records the answer in [`../open-questions.md`](../open-questions.md), writes it into each affected plan entry and sets its **Status** to `todo`, sets the row's Mode to `auto` (unless the ticket is manual by nature: E1-04, E6-03, E10-06, E10-07), and deletes its rows in the blocking table. A ticket blocked only "via" another ticket becomes `auto` when that ticket is `done`.
6. **Who changes a row:**
   - A ticket row becomes `done` **on the ticket's own branch**, in the pre-push step (`docs/engineering/prompts/07-pre-push-checks.md`), so it reaches `main` in the same squash merge as the work.
   - A gate row becomes `done` when the gate reaches GO, in a docs-only pull request `docs(plan): record QA gate <n> GO [GATE-<n>]`.
   - **Adding, removing or reordering a row, or changing its Mode, needs founder authorisation** (an answered open question is that authorisation for rule 5), and happens in the same change that edits the plan.
7. **The register and the plan must agree.** A plan ticket with no row, a row with no plan ticket, or a title that differs stops the orchestrator until fixed.
8. **The Epic column** is the epic label passed to every prompt as `{EPIC}`.

## Register

| # | ID | Title | Epic | Status | Mode |
|---|----|-------|------|--------|------|
| 1 | E1-01 | Rename the project, package, environment and local stack | Epic E1 — Baseline and tooling | done | auto |
| 2 | E1-02 | Make the full suite green without the Valstara documents | Epic E1 — Baseline and tooling | done | auto |
| 3 | E1-03 | Rename CI workflows, the image and the deployment scripts | Epic E1 — Baseline and tooling | done | auto |
| 4 | E1-04 | Verify first: Steam OpenID, profile data and limited accounts | Epic E1 — Baseline and tooling | todo | manual |
| 5 | E1-05 | The settings registry in validated configuration | Epic E1 — Baseline and tooling | done | auto |
| 6 | E1-06 | The Taste Skill tooling for Velskins | Epic E1 — Baseline and tooling | done | auto |
| 7 | E2-01 | Remove the price index, price pages and provider showcase | Epic E2 — Remove what Velskins does not use | done | auto |
| 8 | E2-02 | Remove the Trust Ledger and the trust pages | Epic E2 — Remove what Velskins does not use | done | auto |
| 9 | E2-08 | Remove the theme toggle, the Subslush legacy and the store hand-off export | Epic E2 — Remove what Velskins does not use | done | auto |
| 10 | E2-03 | Remove early access, the reward ladder, coupons and discounts | Epic E2 — Remove what Velskins does not use | done | auto |
| 11 | E2-04 | Remove student ambassadors, the partner flyer and the partner kit | Epic E2 — Remove what Velskins does not use | todo | auto |
| 12 | E2-06 | Remove the survey | Epic E2 — Remove what Velskins does not use | todo | auto |
| 13 | GATE-1 | QA gate 1 — E1 + E2 | E1 + E2 | todo | auto |
| 14 | E3-01 | Crimson Ledger design tokens | Epic E3 — Brand foundation | todo | auto |
| 15 | E3-02 | Self-hosted Schibsted Grotesk, IBM Plex Sans and IBM Plex Mono | Epic E3 — Brand foundation | todo | auto |
| 16 | E3-04 | The Velskins copy layer, forbidden words and required phrases | Epic E3 — Brand foundation | todo | auto |
| 17 | E3-05 | Interface primitives restyled to Crimson Ledger | Epic E3 — Brand foundation | todo | auto |
| 18 | E4-01 | Steam OpenID sign-in and the member session | Epic E4 — Content and flows | todo | auto |
| 19 | E4-02 | Membership keyed by SteamID64, with the e-mail step and double opt-in | Epic E4 — Content and flows | todo | auto |
| 20 | E4-04 | Referral codes in the main platform's format | Epic E4 — Content and flows | todo | auto |
| 21 | E4-05 | Attribution by SteamID64: first touch, immutable | Epic E4 — Content and flows | todo | auto |
| 22 | E4-10 | One launch date and the countdown | Epic E4 — Content and flows | todo | auto |
| 23 | E4-11 | The comparison engine: net payout by marketplace and price | Epic E4 — Content and flows | todo | auto |
| 24 | GATE-2 | QA gate 2 — E3 + E4 | E3 + E4 | todo | auto |
| 25 | E5-01 | Shell: header, navigation and footer | Epic E5 — Front-end redesign, page by page | todo | auto |
| 26 | E5-02 | Hero: launch line, countdown, calls to action and the "What you keep" card | Epic E5 — Front-end redesign, page by page | todo | auto |
| 27 | E5-06 | Comparison section | Epic E5 — Front-end redesign, page by page | todo | auto |
| 28 | E5-12 | FAQ | Epic E5 — Front-end redesign, page by page | todo | auto |
| 29 | E5-14 | Member page `/me` | Epic E5 — Front-end redesign, page by page | todo | auto |
| 30 | E5-16 | Rules, legal placeholder, error, verify and unsubscribe pages | Epic E5 — Front-end redesign, page by page | todo | auto |
| 31 | GATE-3 | QA gate 3 — E5 | E5 | todo | auto |
| 32 | E6-01 | Contract schemas, validator and fixtures | Epic E6 — Export contract | todo | auto |
| 33 | E7-01 | E-mail layout, senders and suppression, rebranded | Epic E7 — E-mails | todo | auto |
| 34 | E7-02 | Verification, reminder and welcome e-mails | Epic E7 — E-mails | todo | auto |
| 35 | E7-03 | The weekly campaign update | Epic E7 — E-mails | todo | auto |
| 36 | E7-04 | The launch announcement e-mail | Epic E7 — E-mails | todo | auto |
| 37 | E8-01 | Admin for members, referrals and exports | Epic E8 — Admin | todo | auto |
| 38 | GATE-4 | QA gate 4 — E6 + E7 + E8 | E6 + E7 + E8 | todo | auto |
| 39 | E9-01 | Funnel analytics for the Velskins joining flow | Epic E9 — Analytics and SEO | todo | auto |
| 40 | E9-02 | Titles, sitemaps, social cards and `llms.txt` | Epic E9 — Analytics and SEO | todo | auto |
| 41 | E2-05 | Apply the age decision to the copied age mechanics | Epic E2 — Remove what Velskins does not use | todo | manual |
| 42 | E2-07 | Apply the language decision to the language layer | Epic E2 — Remove what Velskins does not use | todo | manual |
| 43 | E3-03 | Logo mark, favicon and touch icon | Epic E3 — Brand foundation | todo | manual |
| 44 | E4-03 | Steam persona, avatar and the non-limited account check | Epic E4 — Content and flows | todo | manual |
| 45 | E4-06 | The partner program: kinds, application, approval and dashboard | Epic E4 — Content and flows | todo | manual |
| 46 | E4-07 | Giveaway 1 entries: joining, referred friends and the cap | Epic E4 — Content and flows | todo | manual |
| 47 | E4-08 | Giveaway 1 entries for sharing on X and joining Discord | Epic E4 — Content and flows | todo | manual |
| 48 | E4-09 | Giveaway 1 rules, draw and winner | Epic E4 — Content and flows | todo | manual |
| 49 | E4-12 | Giveaway 2 and referral competition data, and the pre-launch leaderboard | Epic E4 — Content and flows | todo | manual |
| 50 | E5-03 | Trust strip | Epic E5 — Front-end redesign, page by page | todo | manual |
| 51 | E5-04 | How joining works | Epic E5 — Front-end redesign, page by page | todo | manual |
| 52 | E5-05 | Built for traders who sell | Epic E5 — Front-end redesign, page by page | todo | manual |
| 53 | E5-07 | Giveaway 1 section | Epic E5 — Front-end redesign, page by page | todo | manual |
| 54 | E5-08 | Referral program and Giveaway 2 section | Epic E5 — Front-end redesign, page by page | todo | manual |
| 55 | E5-09 | Referral competition: prize ladder and leaderboard | Epic E5 — Front-end redesign, page by page | todo | manual |
| 56 | E5-10 | Partner program section | Epic E5 — Front-end redesign, page by page | todo | manual |
| 57 | E5-11 | How trading works at launch | Epic E5 — Front-end redesign, page by page | todo | manual |
| 58 | E5-13 | Closing call to action | Epic E5 — Front-end redesign, page by page | todo | manual |
| 59 | E5-15 | Partner pages: information, application and dashboard | Epic E5 — Front-end redesign, page by page | todo | manual |
| 60 | E6-02 | The partners and attributions export | Epic E6 — Export contract | todo | manual |
| 61 | E6-03 | Export run procedure and the freeze at launch | Epic E6 — Export contract | todo | manual |
| 62 | E7-05 | Partner digest and announcement e-mails | Epic E7 — E-mails | todo | manual |
| 63 | E8-02 | Fraud review signals for Steam identities | Epic E8 — Admin | todo | manual |
| 64 | E8-03 | Giveaway 1 entry review and the activity-check import | Epic E8 — Admin | todo | manual |
| 65 | E10-01 | Accessibility audit | Epic E10 — Hardening and go-live | todo | auto |
| 66 | E10-02 | Privacy and third-party audit | Epic E10 — Hardening and go-live | todo | auto |
| 67 | E10-03 | Claims and copy audit | Epic E10 — Hardening and go-live | todo | auto |
| 68 | E10-04 | Load and capacity check | Epic E10 — Hardening and go-live | todo | auto |
| 69 | E10-05 | CI check: no Valstara name, domain, colour or ambassador term | Epic E10 — Hardening and go-live | todo | auto |
| 70 | GATE-5 | QA gate 5 — E9 + E10 and the answered tickets | E9 + E10 + answered tickets of E2–E8 | todo | auto |
| 71 | E10-06 | Go-live runbook and cutover | Epic E10 — Hardening and go-live | todo | manual |
| 72 | E10-07 | Production readiness sign-off | Epic E10 — Hardening and go-live | todo | manual |

## Blocking table

Every blocked ticket, what it waits for, and its plan status. Ticket rows here start with a ticket ID, not a number, so the orchestrator does not read them as register rows.

| Ticket | Blocked by | Kind | Becomes `auto` when |
|---|---|---|---|
| E2-05 | PL-OQ-13 | Open question | PL-OQ-13 is answered |
| E2-07 | PL-OQ-04 | Open question | PL-OQ-04 is answered |
| E3-03 | PL-OQ-11 | Open question | PL-OQ-11 is answered and the logo files are supplied |
| E4-03 | OQ-21 | Main-platform question | OQ-21 is answered |
| E4-06 | PL-OQ-17 | Open question | PL-OQ-17 is answered |
| E4-07 | PL-OQ-13; E4-03 (OQ-21) | Open question; dependency | PL-OQ-13 is answered and E4-03 is done |
| E4-08 | PL-OQ-05; E4-07 | Open question; dependency | PL-OQ-05 is answered and E4-07 is done |
| E4-09 | PL-OQ-06, OQ-18; E4-07 | Open questions; dependency | both are answered and E4-07 is done |
| E4-12 | PL-OQ-07, PL-OQ-08, OQ-15, OQ-19 | Open questions | all four are answered |
| E5-03 | PL-OQ-12 | Open question | PL-OQ-12 is answered |
| E5-04 | PL-OQ-12 | Open question | PL-OQ-12 is answered |
| E5-05 | PL-OQ-12 | Open question | PL-OQ-12 is answered |
| E5-07 | PL-OQ-12, OQ-15; E4-07 | Open questions; dependency | both are answered and E4-07 is done |
| E5-08 | PL-OQ-12, OQ-14, OQ-15; E4-12 | Open questions; dependency | all three are answered and E4-12 is done |
| E5-09 | PL-OQ-07, PL-OQ-08, OQ-19, OQ-15; E4-12 | Open questions; dependency | all four are answered and E4-12 is done |
| E5-10 | OQ-24; E4-06 (PL-OQ-17) | Main-platform question; dependency | OQ-24 is answered and E4-06 is done |
| E5-11 | OQ-07 | Main-platform question | OQ-07 is answered |
| E5-13 | PL-OQ-12 | Open question | PL-OQ-12 is answered |
| E5-15 | E4-06 (PL-OQ-17) | Dependency | E4-06 is done |
| E6-02 | PL-OQ-09, OQ-19; E4-06 (PL-OQ-17) | Open questions; dependency | both are answered and E4-06 is done |
| E6-03 | PL-OQ-09, PL-OQ-15; E6-02 | Open questions; dependency | both are answered and E6-02 is done (stays `manual`) |
| E7-05 | E4-06 (PL-OQ-17) | Dependency | E4-06 is done |
| E8-02 | OQ-33 | Main-platform question | OQ-33 is answered |
| E8-03 | OQ-18, PL-OQ-05; E4-09 | Open questions; dependency | both are answered and E4-09 is done |
| E10-06 | PL-OQ-14, PL-OQ-15 | Open questions | both are answered (stays `manual`) |

## Counts

| Milestone | Tickets | Of which blocked | Manual by nature |
|---|---|---|---|
| E1 Baseline and tooling | 6 | 0 | 1 (E1-04) |
| E2 Remove | 8 | 2 | 0 |
| E3 Brand foundation | 5 | 1 | 0 |
| E4 Content and flows | 12 | 6 | 0 |
| E5 Front-end redesign | 16 | 10 | 0 |
| E6 Export contract | 3 | 2 | 1 (E6-03) |
| E7 E-mails | 5 | 1 | 0 |
| E8 Admin | 3 | 2 | 0 |
| E9 Analytics and SEO | 2 | 0 | 0 |
| E10 Hardening and go-live | 7 | 1 | 2 (E10-06, E10-07) |
| **Total** | **67** (+ 5 gates) | **25** | **4** |
