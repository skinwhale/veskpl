# Open questions — Velskins pre-launch site

Status: authoritative register of every question this repository's documents leave open. **Agents never answer these, but no ticket waits for them.** The tech lead lets the ticket carry on with a registered stand-in (`AGENTS.md` §4, "Registered stand-ins"), listed in §6; the question stays open here until the founder answers. Only security, gates and irreversible steps wait for the founder. The founder answers; the tech lead then records the answer here (status `answered`, date, answer), updates the affected documents, and moves each affected ticket from blocked to ready: in [`plan/ticket-register.md`](plan/ticket-register.md) Mode `manual` → `auto` and the blocking table row removed, and in the ticket's plan entry **Status** `blocked` → `todo`.

**Blocking** means the listed tickets cannot be built correctly without the answer. **Non-blocking** means the tickets build a setting, a flag or a pluggable point with the recommended or an empty value, and the founder fills it later without code.

**Main-platform questions.** Questions already open in the main Velskins documentation (`/home/ccbl3/projects/Velskins/docs/open-questions.md`, snapshot in [`sources/main-platform/open-questions.md`](sources/main-platform/open-questions.md)) are **referenced, never duplicated**: OQ-03, OQ-04, OQ-06, OQ-07, OQ-13, OQ-14, OQ-15, OQ-17, OQ-18, OQ-19, OQ-20, OQ-21, OQ-24, OQ-33, OQ-41, OQ-42, OQ-47, OQ-49. The table in §2 lists which pre-launch tickets each one affects. Their answers are recorded in the main repository, not here.

Sources: **BP** = Business Plan v1.1, **BG** = Brand Guidelines v1.0, **TD** = Technical Decisions v1.0 ([`sources/`](sources/)). **Mock-up** = [`design/mockups/`](design/mockups/). **Founder note** = the founder's note on the mock-up, 2026-12-15, recorded verbatim in [`design/design-spec.md`](design/design-spec.md) §1.

---

## 1. Pre-launch questions

| ID | Question | Kind | Blocking | Blocks | Answer by |
|---|---|---|---|---|---|
| PL-OQ-01 | Port the three Valstara commits on `origin/main` that the copy lacks? | Copy gap | No | — | 2026-12-22 |
| PL-OQ-02 | Pre-launch go-live date | BP gap | No (schedule) | — (plan §5 dates) | 2026-12-22 |
| PL-OQ-03 | Exact launch date, time and time zone for the countdown | BP gap | No | — (E4-10 setting) | 2027-01-05 |
| PL-OQ-04 | Keep other languages, or English only and remove the language layer | Gap | **Answered 2026-12-20: English only** | — (E2-07 unblocked) | — |
| PL-OQ-05 | How X-share and Discord-join entries are verified | BG/BP gap | **Answered 2026-12-20: instant entries; the site checks the Discord code (A)** | — (E4-08 waits for E4-07; E8-03 for OQ-18 and E4-09) | — |
| PL-OQ-06 | Giveaway 1: prize, draw date, eligibility, draw procedure, winner checks | BP gap | **Answered 2026-12-19 and 2026-12-20** ((e) is main OQ-18) | — (E4-09 waits for OQ-18 and E4-07) | — |
| PL-OQ-07 | What the pre-launch leaderboard ranks, and how the "pre-launch referral competition" relates to the BP competition | Contradiction mock-up ↔ BP | **Answered 2026-12-20: option 1** | — (E4-12 waits for OQ-19) | — |
| PL-OQ-08 | Referral competition prize ladder | Contradiction BP ↔ founder note | **Answered 2026-12-20: $10,000 / $5,000 / $2,500 items and 7 × $300 balance; starts with the public pre-launch campaign; one prize per referrer** | — (E4-12 waits for OQ-19) | — |
| PL-OQ-09 | Export semantics: who is exported, `attributedAt`, partner statuses, `displayName`, voided referrals | Gap in the contract mapping | **Answered 2026-12-20: export everything; the main platform adds support later** | — (E6-02 waits for OQ-19 and E4-06) | — |
| PL-OQ-10 | Comparison data: marketplaces, verified figures, ranges, currency | BG §7.5 founder input | No | — (E4-11 builds with fixtures behind `comparison.enabled`) | Before `comparison.enabled` |
| PL-OQ-11 | Logo, wordmark and favicon | Mock-up note ↔ BG §6.9 | **Answered 2026-12-20: files supplied; the web files are committed** | — (E3-03 unblocked) | — |
| PL-OQ-12 | Mock-up details that conflict with the Brand Guidelines | Conflict mock-up ↔ BG | **Answered 2026-12-20: follow BG on every row; limited accounts join and can re-check; their referral entries count after the re-check** | — (E4-07 waits only for E4-03) | — |
| PL-OQ-13 | Age confirmation for the waitlist and the giveaways | Legal/compliance gap | **Answered 2026-12-20: no age question** | — (E2-05 unblocked; E4-07 waits only for E4-03) | — |
| PL-OQ-14 | Hosting, DNS, sending domains and legal texts | Out of scope by brief | **Answered 2026-12-20** (legal texts and controller details: placeholder P-011) | — (E10-06 stays `manual`) | — |
| PL-OQ-15 | What happens to the pre-launch site, its data and the Giveaway 1 draw at launch | Gap | **Answered 2026-12-20** | — (E6-03 waits for E6-02) | — |
| PL-OQ-16 | E-mail providers and their paid tiers for Velskins | Gap (paid service) | No | — (E7-01 keeps the adapters; sending stays off) | Before `email.broadcast` |
| PL-OQ-17 | Partner application: who may apply, the fields, Steam sign-in, screening | BP gap | **Answered 2026-12-20** | — (E4-06 unblocked) | — |
| PL-OQ-18 | Social handles (the contact address is answered) | BG §11.3 founder input | No | — (settings, hidden until set) | Before go-live |
| PL-OQ-19 | Item images (hero, Giveaway 1, Giveaway 2, competition prizes) | Founder input | No | — (sections render without images) | Before go-live |
| PL-OQ-20 | Register status `blocked` and the orchestrator's parser | Brief ↔ orchestrator | No (workaround in place) | — | See `velskins-orchestrator/docs/open-questions.md` OQ-O1 |

---

## 2. Main-platform questions that affect pre-launch tickets

| Main OQ | Subject | Effect here | Pre-launch tickets |
|---|---|---|---|
| OQ-03 | KYC provider and thresholds | Winner identity verification. **For Giveaway 1, answered 2026-12-20 under PL-OQ-06 (f): the founder checks the winner by hand, no provider** | — (E4-09 no longer waits for it) |
| OQ-04 | Final seller and withdrawal fee | Fee figures shown are targets; settings `fees.sellerFeeBps = 180`, `fees.withdrawalFeeBps = 50` (non-blocking) | E1-05, E4-11, E5-02, E5-05, E5-06 |
| OQ-06 | Referral competition prizes and end condition | **The pre-launch rule set is answered 2026-12-20 under PL-OQ-08** (recorded in the main repository too); the main platform builds it when its campaigns are built | — |
| OQ-07 | Release timing wording | "Trade Protection: Day 3 of 7 — releases …" in "How trading works" | **E5-11 blocked** |
| OQ-13 | Rounding rules | The comparison and the hero receipt use OQ-13's recommended rounding as a setting (`comparison.rounding`) until it is answered (non-blocking) | E4-11, E5-02, E5-06 |
| OQ-14 | Commission eligibility | Whether regular users are told they earn commission | **E5-08 blocked** |
| OQ-15 | Campaign currency | **Answered 2026-12-20: USD** (recorded in the main repository). Every campaign value is stated in USD; USD is the marketplace's main currency, with display in other currencies | — (E4-12, E5-07, E5-08, E5-09 no longer wait for it) |
| OQ-17 | Attribution after launch | Copy "referrals stay attributed after launch"; post-launch `/r/{code}` on the main site | E5-08 (copy), E6-03 |
| OQ-18 | Giveaway 1 activity check | The marketplace's "active after launch" data for the draw | **E4-09, E8-03 blocked** |
| OQ-19 | Leaderboard identity | Public name on the pre-launch leaderboard and `displayName` in the export | **E4-12, E5-09, E6-02 blocked** |
| OQ-20 | Giveaway 2 draw procedure | Giveaway 2 is now the referral competition's draw for 2nd to 10th place (PL-OQ-08, 2026-12-20); its procedure is decided with the main platform's campaigns | E4-12 (text only) |
| OQ-21 | Steam profile data | **Answered 2026-12-19: yes, as recommended** (recorded in the main repository). Persona, avatar and the limited-account check with Velskins' own key; the joining rules are E4-03's founder decisions (decision 3 amended 2026-12-20 by PL-OQ-12), the evidence is VF-02 | E4-03 (unblocked), E4-07 (waits for E4-03) |
| OQ-24 | Vendor API and multi-market tools | The vendor card's compatibility claim (MastersPanel, SkinDeck, CS2Dock) | **E5-10 blocked** |
| OQ-33 | Device identification | BP §8.4 "accounts linked by IP or device are flagged" | **E8-02 blocked** |
| OQ-41 | Number font | IBM Plex Mono until decided (non-blocking) | E3-02 |
| OQ-42 | Prize fulfilment | How Giveaway 1 prize is delivered | E4-09 (via PL-OQ-06) |
| OQ-47 | Trustpilot score | No score is shown pre-launch; link hidden until set | E5-01 |
| OQ-49 | Display currencies | Comparison section shows EUR only until answered | E4-11 |

---

## 3. Details

### PL-OQ-01 — Port the three newer Valstara commits?
**Source:** `docs/00-valstara-prelaunch-review.md` §1. The copy is `688931c8` (the main folder's working tree); Valstara's `origin/main` has #292 (plainer e-mails, one-click confirm, sign-in to `/me`), #293 (store-credit prizes, 13+, signup card) and #294 (one coupon per referral, `/me` redesign).
**Options:** 1 port none · 2 port #292's e-mail simplifications only · 3 port all three.
**Recommendation:** 1. Every surface they change is removed (coupons, store credit, 13+) or rebuilt for Steam sign-in (`/me`, signup, e-mails) by this plan.
**Non-blocking.**

### PL-OQ-02 — Pre-launch go-live date
**Source:** BP §8.4 ("Pre-launch site live in early 2027, built from the existing template within 3–4 weeks"), BP §13 Phase 0 (December 2026 – early 2027). No date is given.
**Options:** 1 a fixed date four weeks after work starts (2027-01-15 if work starts 2026-12-18) · 2 a later date in Q1 2027 · 3 "when ready", no date.
**Recommendation:** 1, 2027-01-15, with the blocked tickets' answers due by the "Answer by" dates above. The plan (§5) is scheduled against it.
**Non-blocking** (schedule only).

### PL-OQ-03 — Exact launch date and time
**Source:** BP §1, §8.4, §13 ("July 2027"); BG §4.2 hype tone "Countdown + concrete benefit"; mock-up 01 shows a days/hours/minutes/seconds countdown.
**Question:** Which day and time (and time zone) does the countdown count to? Is the date public from day one?
**Options:** 1 a fixed date and time now · 2 "July 2027" text only until the founder sets the date (countdown hidden) · 3 a date that may move, with a published changelog.
**Recommendation:** 2 until decided, then 1. `launch.at` (setting) empty hides the countdown; the copy "Launching July 2027" is shown from BP.
**Non-blocking:** E4-10 builds the countdown hidden while `launch.at` is empty.

### PL-OQ-04 — Languages
**Source:** Valstara serves English plus de, fr, pl, sv, it, es (`src/copy/languages/*`, 438 translation files of Valstara copy). TD §20: Phase 1 "English UI with i18n setup"; Phase 3 "Nordic languages". BG §2.3 allows localisation such as "Velkommen"; BG §6.6 notes Polish users. Nothing says which languages the pre-launch site has.
**Options:** 1 English only: remove the language layer, the menu, `hreflang` and all translations · 2 English only now, keep the language layer switched off for later · 3 English plus named languages, translated from new Velskins copy.
**Recommendation:** 1. Every translation is Valstara copy and must be rewritten anyway; a dormant layer is dead code under the Definition of Done; TD puts languages in Phase 3.
**Answered (founder, 2026-12-20): option 1, English only.** The site keeps no language other than English. E2-07 removes the language layer: the language menu, `hreflang`, the language routes and sitemaps, the language field on forms, `config/languages.json`, the `site.languages` flag and all six translations (de, es, fr, it, pl, sv), with the language checks and the legacy translation fixtures that only they read. Other languages come back only through a new founder decision, written from Velskins copy (TD §20 puts them in Phase 3).
**Blocks:** E2-07 until 2026-12-20; now unblocked (`auto` in the register, plan **Status** `todo`).
**Also reaches (noted by the tech lead, 2026-12-20):** every ticket that rewrites, or adds keys to, an English source that still has installed translations. E3-04 is first (`src/copy/layout.ts`, `primitives.ts`, `error-pages.ts`, `security.ts`, `seo.ts`); E4-02, E4-10, the E5 section tickets and E7 follow. `config/languages.json` publishes all six languages, so the language checks apply to these sources: `checkLanguageCompleteness` needs every English key in every translation, and `checkTranslationSources` fails when a translated English source no longer matches its recorded blob. Each way through then breaks a rule. If the translations stay as they are, or the translated keys are deleted, a check fails. Recording the new blob over an old translation would weaken a check, and writing a translation would invent copy. A stand-in never changes a check (`AGENTS.md` §4), so these tickets cannot pass the checks on such a file until the founder answers this question or decides how those translations are treated in the meantime. An answer before E3-04 builds removes the problem for all of them. The **Blocks** line above stays as it is; changing it is the founder's call. **Settled by the answer:** once E2-07 is done no installed translation is left, so E3-04 and the later copy tickets change English sources only (E3-04 waits for E2-07, founder decision D-066).

### PL-OQ-05 — Verifying X-share and Discord-join entries
**Source:** BP §8.4 ("1 entry for sharing on X; 1 entry for joining the Velskins Discord"); BG §7.4 ("sharing on X (verified through a tool such as Gleam), and joining the Velskins Discord (verifiable)"). AGENTS.md rule 1: no third-party request from a rendered page; TD §4 / AGENTS.md: third parties only through a provider interface.
**Question:** How is each action verified?
**Options:** 1 Gleam (or similar) hosted widget: third-party script on the page, a new paid service · 2 server-side checks: X share by a submitted post URL checked by an admin, Discord by Discord OAuth (`identify` + `guilds` scope) through a new provider · 3 manual review only: the member submits the post URL and their Discord name; an admin confirms in the admin tool · 4 drop these two entries at launch of the site, add later.
**Recommendation:** 3 for the site's go-live (no new service, no third-party script), with 2 for Discord later if volume makes manual review heavy. Entries granted only after admin confirmation.
**Answered in part (founder, 2026-12-20).** The founder chose instant entries checked at the winner review, in place of the recommended admin confirmation:
1. Each entry has its own button in the member area, for example "Share your referral link on X". The button opens a dialog (a modal box; E5-07 picks the presentation within the Brand Guidelines) with short instructions and one field.
2. **X:** the dialog asks the member to share, then paste the link to their X post, and press Complete. The entry is granted at once. Nothing is verified at this step; the field only accepts the form of an X post link (E4-08 Security).
3. **Discord:** the member joins the Velskins Discord server and asks a Velskins giveaway bot there ("Verification for giveaway entry") for a one-time code, pastes the code in the dialog and presses Verify. The bot is Velskins' own, built for this.
4. **At the draw**, a drawn winner's X link and Discord code are checked. A missing or fake post, or a fake code, disqualifies the winner, and a new draw follows (as E4-03 decision 4).
**Answered (founder, 2026-12-20): option A.** The site checks each Discord code when it is entered. The Velskins bot works through Discord's interactions endpoint: Discord sends the site a signed request with the member's Discord user ID and the time they joined the server, and the site answers with a one-time code only that member sees. No separate bot program runs. The dialog accepts only a code the bot issued, unused and unexpired, and grants the entry at once. Server membership is checked only for a drawn winner, through Discord, at the draw. The rule is **"a member of the Velskins Discord server when drawn"**: leaving and rejoining before the draw counts. The site does not track members who leave (option C). Options B and C were not chosen.
A Verify-first check of the interactions endpoint and the member lookup is E4-08's first step, before it builds on them *(decided by the tech lead)*.
**Blocks:** E4-08 and E8-03 until 2026-12-20. E4-08 now waits only for E4-07; E8-03 waits for OQ-18 and E4-09.

### PL-OQ-06 — Giveaway 1 details
**Source:** BP §8.4 (~$1,500 skin, funded by Velskins, "drawn a few weeks after launch", entries, "rules disqualify fake accounts", activity and linked-account checks, 37-day hold, identity verification for winners); BG §4.5 ("Drawn on [date] in an audited draw; the winner is verified and announced in Discord"; "non-limited Steam account").
**Questions:** (a) the prize item (name, wear) and its stated value; (b) the exact draw date and time; (c) the draw procedure: reuse the copied drand-based audited draw (seed round published in advance, snapshot hash, reproducible), or another; (d) eligibility: non-limited Steam account, countries excluded, age (PL-OQ-13); (e) which entries count at the draw (activity check per OQ-18 for referred entries); (f) winner checks: identity verification (OQ-03), 37-day hold, fulfilment (OQ-42); (g) the rules text (founder/legal input).
**Recommendation:** (c) reuse the copied drand procedure (it already meets "audited draw" and reproducibility); (d) non-limited account required at entry time and re-checked at the draw; (e) per OQ-18's recommendation; the rest are founder inputs.
**Answered in part (founder, 2026-12-19, with main OQ-21):** (d) a Steam account that is limited when it joins is never eligible, and the result is not re-checked later *(amended 2026-12-20 by PL-OQ-12: the member can re-check)*. A member whose Steam check could not run at joining is eligible. (f) The winner review checks such a winner's data and logs, and a winner found to have abused this is replaced by a new draw (E4-03 decisions 3 and 4). What a VAC, game, trade or community ban means for eligibility is still open under (d): E4-03 records the ban flags without using them.
**Answered in part (founder, 2026-12-20): (a) the prize.** The prize is a **Karambit knife skin worth about $1,500**, and which Karambit is not announced. The site shows a Karambit silhouette, the knife's shape with the skin hidden, and the value ($1,500) beside it. This keeps some mystery, and Velskins does not have to buy and hold a skin whose price moves before the draw. If the founder buys the skin before the draw, its reveal is announced as a marketing moment; the site then shows the real item through `campaign.giveaway1.prizeName` and its image (PL-OQ-19), with no code change. The silhouette image is a founder input under PL-OQ-19.
**Answered (founder, 2026-12-20): the rest, except (e).**
- (b) **The draw date and time are a setting the founder fills in later** (`campaign.giveaway1.drawAt`). The rules and the section show the date once it is set.
- (c) **The copied drand-based audited draw is reused.** The randomness round is published in advance, the entry snapshot is hashed, and anyone can reproduce the result.
- (d) **Steam bans (VAC, game, trade, community) do not affect eligibility.** A winner whose Steam account cannot receive a trade when the prize is sent is replaced by a new draw. **No country is excluded for now**; the question comes back with the legal texts (P-011). *(The founder's answer to excluded countries was the bare "Q5." after "same with Q4", recorded as agreeing with the recommendation.)* Eligibility is otherwise as before: a waitlist member whose Steam account is not limited. PL-OQ-12 sets how a limited member can re-check and become eligible.
- (f) **The founder checks the winner's identity by hand.** No ID-check provider is used for Giveaway 1. The 37-day prize hold stays (BP §8.4).
- (g) **The rules text is a placeholder for now**, like the legal pages (stand-in P-012). The real rules must be published as a rules version before `giveaway.open` is switched on, because every entry records the rules version it was made under.
- (e) The activity check on referred friends' entries is main OQ-18, still open.
**Blocks:** E4-09 until 2026-12-20 for this question. E4-09 now waits for OQ-18 and E4-07.

### PL-OQ-07 — The pre-launch leaderboard and the "pre-launch referral competition"
**Source:** Mock-up 08 ("Pre-launch Referral Competition", "Top 10 referrers share $15,000 in prizes", columns Rank, User/Partner, Referrals, Net Fee Generated, Current Prize). Founder note: show the leaderboard so visitors see activity. BP §8.4: the referral competition **starts after Giveaway 2** (after launch) and is **ranked by net fee revenue**, which only exists once trades happen; TD §15: meters and leaderboard are computed on the main platform. BG §7.4: leaderboards public at all times.
**Question:** What does the pre-launch site rank and show before launch, and under what name?
**Options:** 1 a pre-launch referral leaderboard ranked by **completed referrals** (referred friends who signed in with Steam and verified e-mail), with no prize attached and a clear line that the prize competition starts after Giveaway 2 and is ranked by net fee revenue on the marketplace · 2 the competition section shows rules and prizes only, no leaderboard until launch · 3 a pre-launch competition with its own prizes for referrals (new prizes, new rules).
**Recommendation:** 1. It shows activity (founder note) without inventing a ranking BP does not define and without implying that waitlist referrals win the competition prizes. The "Net fee generated" and "Current prize" columns are not shown before launch (no data exists). Name: "Referral leaderboard".
**Answered (founder, 2026-12-20): option 1.** Before launch the leaderboard ranks referrers by completed referrals (referred friends who signed in with Steam and verified their e-mail), with no prize attached. It says that the referral competition is decided on the marketplace by the net fee revenue that referred users generate (PL-OQ-08). The "Net fee generated" and "Current prize" columns are not shown before launch. The public name on each row is main OQ-19, still open.
**Blocks:** E4-12 and E5-09 until 2026-12-20 for this question. They now wait for OQ-19, and E5-09 also for E4-12.

### PL-OQ-08 — Referral competition prize ladder
**Source:** BP §8.4: pool about $15,000; 1st AWP | Dragon Lore (FN, non-Souvenir) shown as the item; 2nd about $3,000; 3rd about $1,500; 4th–10th share the rest. TD §22.6 and main OQ-06: proposed rule ("a skin of your choice up to $3,000 / $1,500", guaranteed minimum for 4–10, overflow). **Founder note (2026-12-15): 2nd "another item at $5,000 in value", a 3rd-place item, 4th–10th "on-site balance … a couple of $100".** These differ on 2nd place's value and on the form of 4th–10th prizes (on-site balance did not appear in BP).
**Question:** Which ladder is published?
**Options:** 1 BP / OQ-06 proposal · 2 the founder note: 2nd an item of about $5,000, 3rd an item (value?), 4th–10th on-site balance (amount each?) · 3 another.
**Recommendation:** Decide together with main OQ-06 and OQ-15 so the pre-launch site and the main platform publish one rule set; the site renders whatever ladder is configured (`campaign.competition.prizes`) and shows nothing until it is set. Note that a pool of $15,000 cannot hold Dragon Lore (~$8,100–8,600) + $5,000 + a 3rd item + 7 × "a couple of $100" without exceeding it.
**Answered (founder, 2026-12-20).** One referral competition after launch with ten prizes, and Giveaway 1 beside it. Together they are promoted as **about $21,000 in prizes**.
1. **What counts:** the net fee revenue that a referrer's referred users generate on the marketplace. Regular members and partners who refer both take part.
2. **1st place is not drawn.** It goes to the referrer whose referred users generated the most net fee revenue. Example: a referrer whose 500 referred users generated more net fee revenue beats one whose 1,000 referred users generated less. The prize is an **AWP | Dragon Lore (Factory New) worth about $10,000**. If the item is worth less than $10,000 when the competition ends, the winner also gets the difference as on-site balance.
3. **2nd to 10th place are drawn.** A referrer gets 1 entry for every $10 of net fee revenue their referred users generate. The winners are drawn at random, so more entries give a better chance, never a certain win. 2nd place: an item worth about $5,000. 3rd place: an item worth about $2,500. 4th to 10th place: **$300 of on-site balance each**, fixed.
4. **On-site balance can only be spent on items. It can never be withdrawn as cash.**
5. **The value:** the three items, about $17,500, plus 7 × $300 = $2,100, make $19,600 for the competition. With Giveaway 1's Karambit (about $1,500) the total is about $21,100, promoted as "about $21,000". If the items rise in price before the competition ends, the prizes stay the same items and the competition's target rises with them (the earlier part of this answer). The promoted figure stays about $21,000; the higher figure is internal.
6. **BP §8.4's Giveaway 2 is now the competition's draw for 2nd to 10th place.** This replaces the earlier partial record of the same day, in which Giveaway 2 was a separate draw before the competition and 4th to 10th got about $200 or more. All amounts are in USD (main OQ-15, answered 2026-12-20).
**Answered (founder, 2026-12-20, follow-up): start, end and one prize per referrer.**
7. **Start:** the competition starts when the pre-launch campaign opens to the public. Referrals made from then on count for it.
8. **What is counted from when:** the net fee revenue of referred users is counted from the marketplace launch in July 2027 (`launch.at`). No revenue exists before then.
9. **End:** the competition ends when the net fee revenue counted for it reaches the prizes' value at that time (point 5).
10. **One prize per referrer.** The 1st-place winner is left out of the draw for 2nd to 10th place, and a referrer drawn a second time is skipped and the draw continues *(the mechanics were the tech lead's recommendation, which the founder confirmed)*.
Main OQ-06 records the same rule set.
**Blocks:** E4-12 and E5-09 until 2026-12-20 for this question. They now wait for OQ-19, and E5-09 also for E4-12.

### PL-OQ-09 — Export semantics for the main platform's import
**Source:** Main `specs/referrals-partners-campaigns.md` §1, §2.1 (`PrelaunchPartnerLine`, `PrelaunchAttributionLine`); Valstara's export rules (`docs/00-valstara-prelaunch-review.md` §4 row 15); [`change-inventory.md`](change-inventory.md) §4.
**Questions:** (a) Which referred people are exported: everyone who signed in with Steam through a referral, or only completed waitlist members (Steam + verified e-mail)? (b) `attributedAt`: when the referred person first signed in with the code, or when they completed the e-mail step? (c) Which partners are exported: approved, or also paused/terminated (Valstara exported contracted partners, including terminated)? (d) Are regular members who referred someone exported as partners of kind `user` (main spec §1 says every referrer is a `partners` row), and what is their `displayName` (OQ-19)? (e) Are referrals voided by fraud review exported (the main contract has no "voided" field)? (f) Does a partner's `steamId64` have to be known (it is optional in the contract)? (g) The main documents use `SteamId64Schema` without defining it (the main glossary says "17-digit Steam account ID"); is it exactly `^[0-9]{17}$`?
**Recommendation:** (a) completed members only (BP's entry and referral rules count "joins and verifies their email"; Valstara's rule that nothing counts unverified); (b) the Steam sign-in time (first touch); (c) `active` and `paused` partners with `approvedAt`; terminated not exported; (d) yes, kind `user`, `displayName` per OQ-19's recommendation (Steam persona name at export time); (e) not exported; (f) yes for partners, which PL-OQ-17's recommendation makes possible. (g) `^[0-9]{17}$`, confirmed by the main platform's owner when its shared package defines the schema.
**Answered in part (founder, 2026-12-20): export everything relevant.** All of it may matter to the main platform later, so the export carries: (a) **every member**, including those who signed in with Steam but did not verify an e-mail, with their Steam data and their e-mail when verified, so that each has a profile on the main platform when they first sign in there; (b) **every timestamp** the site keeps (the Steam sign-in with the code and the e-mail completion); (c) **every partner in every status**, with its status; (d) regular members who referred someone, as referrers; (e) **voided referrals too**, marked as voided. (f) A partner's `steamId64` is exported when known: under PL-OQ-17 partners apply without Steam sign-in. (g) stays the tech lead's recommendation.
**The main platform follows later (founder, 2026-12-20).** The main platform's import (`specs/referrals-partners-campaigns.md` §2.1, M6-01) accepts only partner and attribution lines today. Nothing changes there now: when its development starts, the main platform adds support for every line and field the pre-launch export carries. Nothing here waits for it. E6-02 exports the main contract's partner and attribution lines unchanged, and documents its own lines for everything else (members, partner status, both timestamps, voided referrals) in [`data/export-contract.md`](data/export-contract.md).
**Answered (founder, 2026-12-20):** voided referrals are exported as a record only. They never become attributions, never earn commission and never count on the marketplace. Waitlist members, with their e-mail addresses, move to the marketplace as ready-made profiles; the privacy notice says that pre-launch data moves to the marketplace at launch (P-011).
**Blocks:** E6-02 and E6-03 until 2026-12-20 for this question. E6-02 now waits for OQ-19 and E4-06; E6-03 for E6-02.

### PL-OQ-10 — Comparison data
**Source:** Founder note: a compact comparison with Velskins on the left at a default price (e.g. €100) and CSFloat on the right by default, switchable to Skinport, Buff Market, SkinBaron "etc.", with a user-set price (e.g. €100, €300, €500, €1,000) because tiers change (Skinport 6% at €1,000+). BP §2.3 (fee table, December 2026), §8.6 (factual, dated, sourced, no negative claims); BG §1.3 (fee advantage holds €100–€998; "never say cheapest without a dated, sourced comparison"), §4.4, §7.5 (every competitor figure checked manually on the competitor's site on the day of publishing; best-case current figure; date and source on every figure; method visible).
**Questions:** (a) the marketplaces offered and their order; (b) for each, the verified fee schedule (seller fee and tiers, withdrawal fee, currency conversion) with the date checked and the source URL; (c) how a range ("0.5–2.5%") becomes one best-case figure; (d) how USD-paying marketplaces are compared for a EUR seller (BG: "+0.6–1% for non-USD payouts"); (e) who re-checks figures and how often.
**Recommendation:** (a) CSFloat, Skinport, Buff Market, SkinBaron, as in the founder note; (b) entered by the founder into `config/comparison.json` (schema in E4-11) with `checkedOn` and `sourceUrl` per figure; (c) the lowest figure of the range (best case for the competitor, BG §7.5); (d) shown as the competitor's best-case EUR payout including its stated conversion cost; (e) the founder re-checks before every publication and at least monthly; a figure older than `comparison.maxAgeDays` (default 31) hides that marketplace.
**Non-blocking:** E4-11 and E5-06 build and test with fixtures behind `comparison.enabled` (default off); the founder turns it on after entering verified data.

### PL-OQ-11 — Logo, wordmark and favicon
**Source:** Founder note: the mock-up's logo "is just a mock-up, a made-up logo… not 100% sure that will be the one we use". BG §6.9 (logo direction and constraints: 16 px and 48 px, one colour, wordmark in Schibsted Grotesk, no letter-only marks).
**Options:** 1 the founder supplies final logo files (SVG mark, wordmark, favicon, touch icon) · 2 ship a text wordmark "VELSKINS" in Schibsted Grotesk with no mark, and a favicon from the wordmark's "V" (BG lists letter-only marks under "avoid") · 3 use the mock-up mark as a temporary logo.
**Recommendation:** 1. Until then the header shows the text wordmark (option 2's wordmark only, allowed by BG §6.9 "Wordmark in or derived from Schibsted Grotesk"), and E3-03 (mark, favicon, touch icon) stays blocked.
**Answered (founder, 2026-12-20): option 1, the final files are supplied.** The logo kit is `docs/brand/velskins-logo/` in the main project folder, with its own `README.md` saying which version goes where. It holds the master SVG, the horizontal and stacked lockups, the symbol (normal, small, micro), the wordmark, the app icons, the favicons (`favicon.svg`, `.ico`, 16–96 px), the Apple touch icon, the web-app icons, the link-preview image, e-mail headers, social images, print files and the brand guide. The mock-up logo is not used.
**Committed (founder's choice, 2026-12-20): only the files the site uses.** They are in [`brand/velskins-logo/`](brand/velskins-logo/): the kit's README; from `02-logos/`, every SVG and the PNGs at 16, 32, 48, 512 and 1024 px; all of `03-web-app/` (favicons, app icons, link-preview image); and all of `05-email/` (e-mail headers). The master, the 2048 and 4096 px PNGs, the PDF and EPS files, the social images, the print files, the brand guide and the special-use versions stay with the founder, outside this public repository. The README still names their folders.
**Blocks:** E3-03 until 2026-12-20; now unblocked.

### PL-OQ-12 — Mock-up details that conflict with the Brand Guidelines
**Source:** Mock-up screens 01–12 vs BG §4.4, §6.1, §6.5, §7.4, BP §8.4, `brand/copy-rules.md`.

| # | Mock-up | Rule | Screens | Recommendation |
|---|---|---|---|---|
| a | "No gambling, ever · No case battles or betting"; "No case opening, no coinflips, no betting" | BG §4.4 forbids "bet", "case opening", "case battle" (the CI scan matches whole words, also in a negation) | 02, 04 | "No gambling, ever." plus BG §9-style wording without the listed words: "No gambling sponsors, partners or features." |
| b | Teal chips on "1.8% FLAT" and "Referrals stay attributed for life"; "STEAM VERIFIED" chip | BG §6.1 rule 4: teal means "your money arrived" (paid, released, verified, positive balance) | 04, 07 | Neutral outlined chip (Bone on Ink-700) for "1.8% flat" and attribution; teal only for "verified" states |
| c | A red filled "Covert" pill and a "StatTrak" chip on the Giveaway 1 card | BG §6.5: rarity only as a 3 px card edge plus a text tag in Bone; StatTrak/Souvenir as small outlined chips | 06 | Follow BG §6.5 |
| d | "Referrals stay attributed for life" | BP §8.4: "Referrals made during the pre-launch stay attributed after launch"; "for life" is the partner commission (BP §8.5), and regular users' commission is OQ-14 | 07 | "Referrals stay attributed after launch" |
| e | An e-mail field before Steam sign-in (how-joining step 2, closing CTA) | BP §8.4: "sign in with Steam, then an immediate prompt for an email address" | 03, 12 | The e-mail field appears only after Steam sign-in; signed-out the block shows the Steam button |
| f | "Current payout times published openly" | BP §8.8 / BG §1.4: payout times are published once payouts exist; none exist pre-launch | 04 | "Payout times will be published from launch." |
| g | "Every $10 of fee revenue = 1 entry" | BP §8.4: "net fee revenue" | 07 | "Every $10 of net fee revenue … gives 1 entry" (currency per OQ-15) |
| h | Crimson-filled numbered step badges and a crimson-filled giveaway card top border | BG §6.1 rule 1: crimson is identity for logo, primary buttons and key brand moments | 06, 10 | Allowed as a key brand moment on the Giveaway 1 card border only; step badges in Ink-700 with Bone numbers |

**Question:** Follow BG on each row (the recommendation column), or keep the mock-up?
**Recommendation:** Follow BG on every row.
**Answered (founder, 2026-12-20): follow BG on every row.** The mock-up is a visual example of what is wanted, never the exact copy, words, colours or placement: wherever it breaks the Brand Guidelines or the copy rules, they win, on every screen. Rows a to h are decided as the recommendation column says. The founder also set the joining flow (row e):
1. The visitor sees only the Steam sign-in, and signs in.
2. When the Steam checks pass, the site says they have joined the waitlist and asks for their e-mail address.
3. After they submit it, the site says a confirmation e-mail was sent to that address, that they open it to confirm, and that they check their spam or junk folder if it is not in the inbox.
4. The e-mail uses the Velskins e-mail template, is short and plain, and has one button that confirms the address.
5. The button opens the site, which confirms the address by itself: no second button. While it works, the page shows a loader.
To keep mail scanners that open links from confirming an address, the page sends the confirmation from a script once it has loaded, and shows a button only to a browser without JavaScript *(decided by the tech lead: an implementation detail of step 5)*. E4-02 owns the flow, E7-02 the e-mail, E5-04 and E5-13 the join block, and E5-16 the `/verify` page.
**Limited accounts (founder, 2026-12-20): E4-03 decision 2 stays, and a re-check is added.** "When the Steam checks pass" in step 2 means a non-limited account goes straight to the e-mail step.
1. A limited account first sees the limited-account step (E4-03 decision 2). If the visitor accepts that they will not be eligible for giveaways, they go on to the e-mail step. If they decline, no member is created and they are not on the waitlist.
2. A limited member's area says **"Not eligible for giveaways"**, gives Steam's instructions for lifting the limit (spend $5.00 USD in the Steam store and meet Steam's other requirements), and has a **re-check button**.
3. The site never re-checks by itself. When the member presses the button and Steam now says the account is not limited, the member becomes eligible at once: they get the entry for joining, and the other ways to earn entries (sharing on X, joining Discord) become available.
4. Until then, every way to earn an entry is shown greyed out and cannot be used, and the server refuses each one whatever way it is requested.
This amends E4-03 decision 3 ("decided once, at joining").
**Answered (founder, 2026-12-20, follow-up): yes.** Friends a limited member referred before the re-check count for that member's referral entries once the re-check makes them eligible, up to `campaign.giveaway1.entries.referralMax` and the cap. E4-07 now waits only for E4-03.
**Blocked:** E5-03 (a), E5-04 (e), E5-05 (a, b, f), E5-13 (e) until 2026-12-20, now unblocked. E5-07 (c, h) and E5-08 (b, d, g) now wait only for their other questions.

### PL-OQ-13 — Age confirmation
**Source:** Valstara collected 13+ (waitlist), 16+ (marketing) and 18+ (giveaway) boxes behind `waitlist.age_13`, pending a lawyer's review. Velskins BP, BG and TD say nothing about age; BG §7.4 requires a non-limited Steam account; Steam itself requires users to be 13+. Legal and compliance are out of scope for this plan.
**Options:** 1 no age question: Steam's own age requirement applies · 2 one 18+ confirmation for giveaway entries only · 3 the Valstara three-box model.
**Recommendation:** None from the tech lead: this is a legal question. Until answered, E2-05 keeps the copied mechanics switched off and E4-07 cannot define entry eligibility.
**Answered (founder, 2026-12-20): option 1, no age question.** The site asks no age question anywhere: not on joining, not for giveaways, not in the partner application. Valstara's three age boxes are not shown and are removed. Steam's own age requirement applies.
**Blocked:** E2-05 and E4-07 until 2026-12-20. E2-05 is unblocked; E4-07 now waits only for E4-03.

### PL-OQ-14 — Hosting, DNS, sending domains, legal texts
**Source:** Brief, hard rule 8: hosting provider, legal texts and compliance are out of scope; the copied deployment structure is kept and renamed. BG §2.5: `velskins.com` owned.
**Questions:** (a) the host for the pre-launch site; (b) Cloudflare account and zone for `velskins.com`; (c) sending subdomains (recommended pattern from the copy: `send.velskins.com` for transactional, `mail.velskins.com` for broadcast) and their DNS authentication; (d) the privacy notice, terms and giveaway rules texts; (e) the data controller and contact details shown on legal pages.
**Recommendation:** Founder decisions with their advisers. Code keeps every one of these as configuration; legal pages ship as placeholder routes that say the page is being prepared and carry no legal text (E5-16).
**Partly answered (d), Cloudflare Turnstile only (2026-12-16, D-007 option A):** Velskins discloses Turnstile in the wording recorded in [`legal/compliance.md#cloudflare-turnstile-processor-disclosure`](legal/compliance.md#cloudflare-turnstile-processor-disclosure); not reviewed by a lawyer; review required before go-live. The founder approved the wording as written on 2026-12-16. The rest of (d) and (a), (b), (c), (e) stay open.
**Answered in part (founder, 2026-12-20):** (a) the host is a **Contabo VPS in the EU region**. (c) the sending domain is **`mail.velskins.com`**. (d) the legal texts never block a ticket: until they are written, the privacy notice, the terms and the other legal pages carry placeholder text that says it is a placeholder (E5-16 builds them so), registered as stand-in P-011, and the founder supplies the real texts before go-live.
**Answered (founder, 2026-12-20): the rest.**
- (b) The DNS for `velskins.com` is on **Cloudflare**.
- (c) Transactional e-mails (confirmations, reminders, entry receipts) send from **`mail.velskins.com`**. Updates and marketing send from a second subdomain, **`news.velskins.com`** (named by the tech lead at the founder's request). Spam complaints about marketing then cannot hurt the delivery of confirmations.
- (e) The data controller is the legal entity responsible for members' personal data under the GDPR: the company's name, address, registration number and privacy contact. Its details are a placeholder within P-011 until the legal texts are written.
**Blocks:** E10-06 until 2026-12-20. E10-06 stays `manual` by nature.

### PL-OQ-15 — The pre-launch site at and after launch
**Source:** BP §8.4 (Giveaway 1 drawn "a few weeks after launch"; referrals stay attributed after launch); main M6-01 (import from the pre-launch export); Valstara's cutover swapped the host behind the domain.
**Questions:** (a) When is the final export run and what freezes (sign-ups, referrals, entries)? (b) Where does the pre-launch site live after launch (retired, moved to a subdomain, kept read-only for Giveaway 1 rules and the draw)? (c) Do pre-launch members get anything from the main platform when they first sign in (the import links them by SteamID64)? (d) How long is pre-launch personal data kept after launch?
**Recommendation:** (a) freeze and export at launch minus 24 h, re-export after the freeze for the final import; (b) the marketplace takes `velskins.com`; the pre-launch site moves read-only to a subdomain until the Giveaway 1 draw and prize hold end; (c) nothing beyond the attribution; (d) founder/legal.
**Answered (founder, 2026-12-20):**
- (a) **Sign-ups, referrals and entries freeze 24 hours before launch.** The final export runs after the freeze, and the marketplace imports it.
- (b) **The marketplace takes `velskins.com`, and the pre-launch site moves, read-only, to a subdomain.** The marketplace links to it from low-key places such as the footer and the member dashboard, with links like "Giveaways" and "Referral competition". They open the read-only pre-launch pages with the draws, the rules and the leaderboard. The subdomain is named before launch.
- (c) **Nothing beyond the imported profile and attribution** (PL-OQ-09).
- (d) **The pre-launch database is deleted once all of these hold:** the prize hold has ended, the import has been checked, everything for the giveaways and the referral competition is complete and confirmed, and all data the marketplace needs has been exported and imported.
**Blocks:** E6-03 and E10-06 until 2026-12-20. E6-03 now waits for E6-02.

### PL-OQ-16 — E-mail providers
**Source:** The copy sends through Resend (transactional) and Brevo (broadcast), with paid tiers gating some flags. TD §4 names an `EmailProvider` for the main platform without a vendor. Any paid service is a founder decision.
**Options:** 1 keep Resend + Brevo with Velskins accounts · 2 one provider for both · 3 another vendor.
**Recommendation:** 1, because the adapters, webhooks and tests exist; the founder opens the accounts and the DNS (PL-OQ-14).
**Non-blocking:** code keeps the adapters; `email.broadcast` stays off until the founder confirms.

### PL-OQ-17 — Partner application
**Source:** BP §8.4 ("influencers, creators, community owners and vendors apply and are approved"), §8.5 (creator thresholds as a guide; non-gambling screening of recent videos); BG §5.1 ("Apply for vendor access"), §8; main spec §1 (`kind`, `steamId64` optional). Valstara's form asked full name, e-mail, country, type, channels, audience size, pitch text, preferred code, 18+.
**Questions:** (a) Must an applicant sign in with Steam first (gives `steamId64` for the export)? (b) Which fields per kind (creator, community, vendor)? (c) Are BP §8.5's follower thresholds a hard requirement or guidance for the reviewer? (d) Does the applicant attest to having no gambling sponsors? (e) Can partners choose their code?
**Recommendation:** (a) yes; (b) creator: public name, channel links, audience-size range; community: community name and link, member-count range; vendor: public name, approximate monthly volume range, tools used; all: contact e-mail (the member's verified e-mail) and a 500-character note; (c) guidance only; (d) yes, a required attestation; (e) yes, validated against the main code format and a blocklist.
**Answered in part (founder, 2026-12-20):** (a) **no Steam sign-in to apply.** (b) **one short form for everyone**, with no partner kind to choose and no personal questions beyond what the screening needs: their social media handles on the platforms they are active on; the platforms they are willing to promote Velskins on (a subset); their follower count as a range (less than 5,000 · 5,000–19,999 · 20,000–49,999 · 50,000 or more); their preferred way to be contacted, required (E-mail, Discord, WhatsApp or Telegram), with the matching field required beside it (e-mail address, Discord username, WhatsApp number or Telegram username); and an optional free-text box for anything they want to share. The page does not explain who may apply. (c) **guidance only:** the reviewer looks up the handles and the follower range, and contacts accepted applicants by their chosen method.
**Answered (founder, 2026-12-20): the rest.**
1. **Approval** happens in the admin area. To approve, the founder sets the partner kind (creator, community or vendor) and the partner code. Approval is refused without both.
2. (d) **The application keeps one required checkbox:** the applicant confirms they do not promote gambling sites.
3. (e) **The partner code is set by the founder, never generated.** It follows the main platform's code format and the blocklist (E4-04). Codes are unique without regard to case: `XYZ123`, `xyz123` and `XyZ123` are the same code, so a second one is refused. The founder can change a partner's code later in the admin area. Partners cannot request a change on the site; they ask through their contact channel.
4. **The partner sign-up link.** After approval and the signed contract, the founder generates a sign-up link for that one partner in the admin area and sends it through the partner's chosen contact method. It is not a referral link and must not look like one. Through it the partner signs in with Steam once, and the site links that Steam account to that partner. The link works for that one partner, once *(single use, an expiry of `partners.signupLinkTtlDays`, default 14 days, and a new link replacing the old one: decided by the tech lead)*. After that, the partner opens the dashboard by signing in with Steam.
5. **Platforms offered** in the form: X, YouTube, Twitch, Kick, TikTok, Instagram, Discord, Reddit and Other.
**Blocks:** E4-06 until 2026-12-20; now unblocked. E5-10, E5-15, E6-02 and E7-05 wait for E4-06 (E5-10 also for OQ-24, E6-02 also for OQ-19).

### PL-OQ-18 — Social handles and contact address
**Source:** BG §2.5, §11.3 (claim @velskins or @velskinscom by hand); mock-up 12 footer icons (X, YouTube, TikTok, Instagram, Discord, Reddit); BG §7.1 (no Facebook).
**Recommendation:** settings `social.*` and `contact.email`, each hidden until set.
**Answered in part (founder, 2026-12-19):** the contact address is `support@velskins.com` (`contact.email`; E4-03 sets it). The social handles are still open.
**Non-blocking.**

### PL-OQ-19 — Item images
**Source:** Mock-up 01 (hero item render), 06 (Giveaway 1 item), 08 (Dragon Lore); founder note (Giveaway 2 item image "that I will select"; images for 2nd and 3rd competition prizes). BG §6.7 (renders on neutral graphite, soft studio light). AGENTS.md rule 1 forbids loading images from Steam's CDN on a page view.
**Giveaway 1 (PL-OQ-06 a, 2026-12-20):** a Karambit silhouette, the knife's shape with the skin hidden, until the founder reveals the item.
**Recommendation:** the founder supplies self-hosted renders with the right to use them (`public/images/items/`, listed in `config/campaign.json`); a section without its image shows the item name and a neutral placeholder tile, never another item.
**Non-blocking.**

### PL-OQ-20 — Register status `blocked`
See `velskins-orchestrator/docs/open-questions.md` **OQ-O1**. Until answered, a blocked ticket is `todo` with Mode `manual` in the register, and its plan entry says **Status:** blocked.

---

## 4. Valstara behaviour replaced for Velskins (not open)

The copied Valstara code is a **code template only**. Wherever it behaves differently from the Velskins sources, the Velskins way is built and the Valstara way is deleted. These are **decided**, not questions; each row names the tickets that implement the Velskins behaviour.

| # | Valstara code does | Velskins builds instead | Source | Tickets |
|---|---|---|---|---|
| R1 | Forbids countdown timers | One launch date (July 2027) and a countdown to the real launch time | BG §4.2, BP §1, mock-up 01 | ADR-003, E4-10, E5-02 |
| R2 | No sign-in and no sessions; status links by e-mail | Steam OpenID sign-in and a secure member session; the status links are deleted | BP §8.4, TD §17, mock-up 06 | ADR-001, ADR-002, E4-01, E5-14 |
| R3 | Members identified by e-mail | Members identified by SteamID64, with the e-mail as a verified second step | TD §15, main spec §2.1 | ADR-001, E4-02, E4-05, E6-02 |
| R4 | Referral codes `A–Z0–9`, 4–16 characters | Codes in the main platform's format | Main spec §1, §2.1 | ADR-005, E4-04 |
| R5 | Light-first theme with a toggle | Dark theme only, Crimson Ledger tokens | BG §6.4 | ADR-010, E2-08, E3-01 |
| R6 | Valstara giveaway rules (5 × €300, Hong Kong promoter) | Giveaway 1 as the Business Plan defines it; Valstara rules content deleted | BP §8.4, BG §7.4 | ADR-008, E2-03, E4-07, E4-08, E4-09, E5-16 |
| R7 | At most three islands | Five islands: join block, countdown, comparison, copy link, leaderboard | Design spec §6 | ADR-004, E4-02, E4-10, E5-06, E5-08, E5-09 |
| R8 | Every other Valstara-only feature, name, colour, font, string and file | Deleted or renamed; a CI scan keeps it out | Change inventory | E1-01 … E1-03, E2-01 … E2-08, E3-01 … E3-05, E10-05 |

## 5. Contradictions inside the Velskins sources (open or noted)

| # | Between | What differs | Handled by |
|---|---|---|---|
| C1 | Main spec §1 alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no L) ↔ main import regex `[A-HJ-NP-Z2-9]` (allows L) | Inside the main docs | Not open here: generated codes use the stricter alphabet, which satisfies both (ADR-005). For the main repository's owner |
| C2 | Mock-up 08 "Pre-launch Referral Competition" with "Net fee generated" ↔ BP §8.4 competition after Giveaway 2, ranked by net fee revenue | Pre-launch has no fee revenue | PL-OQ-07 (answered 2026-12-20: option 1) |
| C3 | Founder note competition prizes ↔ BP §8.4 | 2nd place value, 4th–10th form | PL-OQ-08 (answered 2026-12-20: the founder's ladder) |
| C4 | Mock-up ↔ BG on words, teal, rarity, attribution wording, sign-in order | Brand rules | PL-OQ-12 |

## 6. Placeholders to replace before go-live

Each registered stand-in (`AGENTS.md` §4, "Registered stand-ins"), added by the ticket that put it in. Search the project for its marker (`FOUNDER-INPUT P-001`). The founder supplies or decides the item; the stand-in is then replaced and its row removed. This table must be empty before go-live (E10-06).

| P | What the founder supplies or decides | Where the stand-in is | Open question | Ticket |
|---|---|---|---|---|
| P-004 | Confirm the Hong Kong company's legal name and whether it belongs in the footer and organisation metadata, and in the e-mail footer too, and, for broadcast mail, any sender address the law requires (PL-OQ-14 (e); P-019). | `src/layouts/BaseLayout.astro` shows Contact only when `contact.email` is set and omits the legal-entity line. `src/copy/layout.ts` uses Velskins in the copyright. `src/server/seo.ts` omits `legalName`. The e-mail footer (P-019, E7-01): `src/server/email/template-layout.ts` renders no legal-entity line and shows the support address from `contact.email` only while it is set, in the HTML and the plain text; `src/copy/email.ts` holds no legal line or support address. | PL-OQ-14, PL-OQ-18 (contact setting) | E3-04, E7-01 |
| P-005 | Decide whether the context-dependent BG §4.4 entries should fail CI automatically or remain in the E10-03 audit. | `scripts/forbidden-copy.json` key `entries` and `docs/brand/copy-rules.md` §4 | OQ-04 (fee confirmation), E10-03 (claims policy) | E3-04 |
| P-006 | Confirm any additional brand, reserved or profanity terms or lookalikes to block. Terms use A-H, J-N, P-Z and 2-9. Exact terms have 6 to 16 characters. | `config/partner-code-blocklist.json` keys `brand`, `reserved` and `profanity`, and the schema in `src/server/referral/partner-code.ts` | — | E4-04 |
| P-007 | Confirm or supply the partner code hint, form format error and admin refusal in English. The six translations are not needed: PL-OQ-04 was answered English only on 2026-12-20, and E2-07 deletes them with their reviewed translation rows and source-header records. | `src/copy/{partners,admin}.ts` | — | E4-04 |
| P-008 | Decide what the comparison shows when a competitor's cash-out fee exceeds what a sale earns. | `src/server/comparison/index.ts` omits the competitor at that price. | PL-OQ-10 | E4-11 |
| P-009 | Confirm the 0.5% withdrawal fee with Payop before E5-02's hero card or E5-06 shows “97.71%” or “€977.09” publicly, or decide again how to show the payout. This is a go-live condition for both surfaces. | `src/server/comparison/index.ts` computes exact targets from `fees.*`; `src/components/landing/keep-card.astro` shows them on the hero (E5-02). `src/components/landing/comparison.astro` shows them in the comparison's Velskins panel (E5-06). | OQ-04 | E4-11 |
| P-011 | Supply the legal texts: privacy notice (including that pre-launch data moves to the marketplace at launch, PL-OQ-09), terms and any other legal page, the data controller's details, and any country exclusion for the giveaways (PL-OQ-06 d). | The placeholder pages E5-16 builds (`src/pages/privacy.astro`, `src/pages/terms.astro`, `src/copy/legal.ts`) | PL-OQ-14 | E5-16 |
| P-012 | Supply the Giveaway 1 rules text. `giveaway.open` cannot be switched on while the published rules version is this placeholder. | The placeholder rules version E4-09 publishes (`src/content/giveaway-rules/`) | PL-OQ-06 (g) | E4-09 |
| P-013 | Decide whether Steam may read the referral code and campaign tags in OpenID state (readable and recorded) or they must stay hidden (encrypted, recommended). | The encryption layer in `src/server/steam/` | None yet | E4-01 |
| P-014 | Confirm how members prove a data export or deletion request is theirs, signed in with Steam for everyone and by e-mailed link for whoever confirmed the address. Confirm that deletion removes or suppresses an e-mail contact only for a confirmed address. Choose whether deletion wipes the address everywhere, including the do-not-email list, or retains it there and for how long. Decide whether a mailbox link covers both confirmed records when the Steam member and the partner applicant confirmed the same inbox, and whether a record confirmed after issuance needs a new link. The tech lead recommends binding both confirmed records at issuance and requiring a new link for any later confirmation. | DSR subject resolution in `src/server/dsr/` and erasure in `src/server/db/dsr.ts` | None (relates to legal texts, P-011) | E4-02 |
| P-015 | Confirm that people who sign in with Steam but never give an e-mail are kept until they give one, leave, ask to be deleted, or the pre-launch database is deleted after the campaign (PL-OQ-15 (d)), instead of being removed after a set time. | The Retention row in `docs/data/model.md` and the state line in `docs/modules/identity.md` | PL-OQ-15 (d) | E4-02 |
| P-016 | Decide what is kept when someone signs in with Steam, sends an e-mail address and never confirms it: when the link lapses, should their pending marketing “yes” be forgotten? | The expiry that clears the pending marketing consent: `expirePending` in `src/server/db/subscriber-maintenance.ts`, run by `src/server/subscriber/expiry.ts`. | None (relates to the legal texts, P-011) | E4-02 |
| P-017 | Supply the sentence next to the optional e-mail news box on the join form and on `/me`, saved as consent version `v4`. The tech lead recommends “Yes, email me weekly updates and product news from Velskins. Unsubscribe anytime.” | `v4` in `src/copy/marketing.ts`. The consent-row height in `test/signup-states-rendered.test.mjs` follows the wording's line count and is re-read under item 102 when the founder's wording replaces the stand-in. | None (relates to the legal texts, P-011) | E4-02 |
| P-020 | Decide whether the weekly e-mail should list other members (a top 10) and, if so, under what public name. This waits on OQ-19 (leaderboard identity). Also decide whether the weekly run should stop depending on a leaderboard snapshot. | `src/copy/email.ts` (`emailCopy.weekly` has no top-10 keys) and the weekly renderer `src/server/email/weekly-template.ts` (no top-10 section; the job's snapshot pin and the `snapshot_id` payload field stay). | OQ-19 | E7-03 |
| P-021 | Decide whether your name should appear in the heading of the weekly note (for example 'A note from <name>:') through a setting, or whether you sign each note yourself in its text. | `noteHeading` in `src/copy/email.ts` stays "A note from the founder:", with no name, signature or setting. | None (BG §3.1, CI-082) | E7-03 |
| P-022 | Write the launch e-mail: its subject line, preview text, body and button label. Set the marketplace address (`site.marketplaceUrl`) before launch, because the e-mail's button opens it and the e-mail cannot be sent while it is empty. | `emailCopy.launch` in `src/copy/email.ts` holds marked placeholder copy; `scripts/send-launch-announcement.ts` refuses while `site.marketplaceUrl` is empty. | PL-OQ-15 | E7-04 |
| P-023 | Decide how long after the launch e-mail is queued it may still be sent if sending is paused; after that, unsent copies are dropped. Also decide whether lapsed copies may be sent again: today they stay dropped, and admin health and one P2 report them (D-199 item 1). | `launchAnnouncementExpiryMilliseconds` (7 days) in `src/server/email/launch-announcement.ts`. | None (`AGENTS.md` §3 rule 12) | E7-04 |
| P-024 | Decide whether the permanent activity log should also record each member's sign-outs (and verification e-mail resends), or only changes to their own record (news e-mail preference and leaving the list). The stand-in logs only the changes, which keeps the least personal data. | Only marketing (`consent.marketing_granted`, `consent.marketing_withdrawn`) and leave (`subscriber.unsubscribed`) are audited; `src/server/audit/actions.ts` and the sign-out and resend code are unchanged. The assertion is marked in `test/member-page.test.mjs`. | None | E5-14 |
| P-025 | Approve or reword the comparison’s equal-payout sentence. | `landing.comparison.tie` in `src/copy/landing.ts`. | None (design spec §4.6, BG §7.5) | E5-06 |
| P-026 | Decide whether a friend's referral code should still count when they open another page (such as Partners) before signing in. Today it does not, and they must type the code on the main page. | The capture paragraph of `docs/modules/referral.md` and the "Referral attribution silently stops" row of `docs/architecture/fallbacks.md`, each marked `FOUNDER-INPUT P-026`; no code or test changes. | None yet (raised by D-198 / G3-1-P2) | GATE-3 (owner E5-01) |
| P-027 | Decide whether a limited visitor's sign-in and invite details may be kept, encrypted, for up to 15 minutes while they choose to continue or cancel (option A, an exception to the Steam module's rule against storing referral details), or whether "continue" keeps sending them through Steam sign-in again, where a hand-typed invite code can be lost (option C, built). | The limited new visitor waits as a session with no member; "continue" is a second Steam sign-in whose signed state carries the acknowledgement, counted only for the same SteamID64: `src/server/steam/index.ts` (the callback's gate and the start's acknowledgement), `src/server/steam/state.ts` (the `ack` field), `src/islands/JoinBlock.astro` (the limited-account step) and `src/pages/index.astro` (the `steam-limited` state), each marked `FOUNDER-INPUT P-027`; `docs/modules/identity.md`. | Main OQ-21 (answered 2026-12-19; this detail is the tech lead's, D-211) | E4-03 |
| P-028 | Approve or reword two lines in the home page's 'How joining works' section: the line under the heading (now 'Join the waitlist for launch updates and the community draw.', shortened to 'Join the waitlist for launch updates.' while the giveaway is closed) and step 2's line ('After you sign in, enter your e-mail address and confirm it from the e-mail we send.'). | `landing.joining.subline`, `landing.joining.sublineWithoutGiveaway` and `landing.joining.steps.email.line` in `src/copy/landing.ts`, each marked `FOUNDER-INPUT P-028` with its source (BG §9.2; PL-OQ-12, joining flow). | None yet (design spec §4.4, BG §9.2) | E5-04 |
| P-029 | Decide whether the application inbox, the linked Steam session or both can download or delete a linked partner record. Decide whether a Steam-session deletion should purge a contracted partner record and clear its Steam link immediately. | The confirmed mailbox keeps access to its own application. The linked Steam session also covers the record for its SteamID64 and purges and unlinks it on deletion. | P-014 | E4-06 |
| P-030 | Decide whether the old application answers stay under the existing purge and how to assign a new kind to a legacy standard partner. | `0091-partner-steam-link.sql` keeps the old columns and refuses to migrate standard partners. | PL-OQ-17 | E4-06 |
| P-031 | Decide whether applicants who used the old form may be approved, must apply again or may update their old application with the missing answers. | Old applications stay under the existing purge and approval returns 400 `invalid_input`. | P-030 / PL-OQ-17 | E4-06 |
| P-032 | Confirm which contracted partners belong in the admin review CSV and which confirmed address it should carry. | The CSV includes unpurged contracted partners with a verified linked Steam member and confirmed unsuppressed application inbox. | None yet (relates to P-029 and PL-OQ-17) | E4-06 |

The founder confirmed P-001 (the privacy notices say "one browser-storage entry", PL-OQ-14) and P-002 (the FAQ launch answer and closing line change only the word before the launch month, PL-OQ-04) as built, option A, on 2026-12-19. PL-OQ-14 stays open. PL-OQ-04 was answered on 2026-12-20 (English only), so P-002 needs only the English wording; E2-07 deletes its translated versions. P-003 was withdrawn by E2-06, whose migration `0082-remove-survey.sql` drops `subscriber.category_preference`. P-010 (the translated countdown wording, E4-10 item 3) is moot: PL-OQ-04 was answered English only, and E2-07 deleted the six translations with their P-010 markers and removed the row. P-018 was never registered (the stand-in sent as P-018 is P-017, E4-02 item 67), and P-019 (the e-mail footer, E7-01) is recorded in the P-004 row.
