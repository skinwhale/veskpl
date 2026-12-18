# Velskins Pre-Launch — Development Plan v1

Date: 2026-12-15 · Sources: [`../sources/`](../sources/) (BP v1.1, BG v1.0, TD v1.0), the main platform's documents ([`../sources/main-platform/`](../sources/main-platform/)), the founder's mock-up and note ([`../design/design-spec.md`](../design/design-spec.md)), the review of the copied code ([`../00-valstara-prelaunch-review.md`](../00-valstara-prelaunch-review.md)) and the change inventory ([`../change-inventory.md`](../change-inventory.md)).

**Scope is turning the copied Valstara pre-launch site into the Velskins pre-launch site on `velskins.com`, up to its go-live, and its hand-over at the marketplace launch.** The marketplace is the main platform's repository; this plan touches it only through the export contract (E6).

---

## 0. How this plan is governed

**This file is the single source of truth for what gets built.** The source documents, ADRs, design spec and change inventory are *inputs* the tickets reference. When they disagree, the plan is what an agent builds, and the disagreement is a defect to be fixed here.

1. **No ticket is added, removed, resized or reordered without founder authorisation.** An agent that believes a ticket is wrong **stops and asks** (`AGENTS.md` §4) — it never edits the plan and never builds around it.
2. **An agent reads the whole plan before implementing any ticket**, and is the check on it.
3. **Ticket scope is exact.** No scope creep, no unrequested refactors, no scaffolding for future tickets.
4. **Changes are made here first, then implemented.**
5. **Open questions are answered by the founder only** ([`../open-questions.md`](../open-questions.md)). When one is answered, the tech lead (working with the founder, outside the orchestrator: the orchestrator's own tech-lead session may never change a Mode, velskins-orchestrator V-005) records the answer, writes it into the affected tickets as a `**Founder decisions (YYYY-MM-DD):**` block, sets their **Status** to `todo`, and in the register sets Mode `auto` and removes their blocking rows — one `docs(plan)` change, founder-authorised by the answer itself.

**The order and status of the work live in [`ticket-register.md`](ticket-register.md).** A ticket added here gets its register row in the same change. A decision on a ticket is recorded on its entry by the decision session (`docs/engineering/prompts/00-USAGE.md#decisions`).

### Ticket anatomy

Every ticket entry carries, in this order:

- `**Model:**` Opus 5.5 and a reasoning level (§3), then **Priority**, **Flag** and **Area** — the line the orchestrator reads.
- `**Milestone:**` · **Lane** (A platform and server, B front end, C copy and content, D CI, operations and infrastructure — a work-stream hint, not an orchestrator lane) · **Status** (`todo` or `blocked`) · **Effort** (S ≤ ½ day, M ≤ 1 day, L ≤ 2 days of agent work) · **Review** (`standard`, or `human`: auth, referrals, attribution, export, admin, personal data — labelled `human-review-required`).
- `**Depends on:**` tickets that must be `done` · `**Blocked by:**` open questions (`PL-OQ-NN` here, `OQ-NN` main platform), or "via <ticket>" when a dependency is blocked.
- `**References:**` source sections, main-platform documents, mock-up screens, change-inventory rows.
- `**Design skill:** Taste Skill (required)` — on every UI ticket ([design rules](#design-rules-for-every-ui-ticket)).
- `**Goal:**`, `**Scope in:**`, `**Scope out:**`, `**Files:**` (real paths), `**Build:**` (requirements), `**Security:**`.
- `**Acceptance criteria:**` (the contract) · `**Tests:**` · `**Docs:**` (what it must read and update).
- `**Done when:**` the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

A ticket is sized for **one focused agent session producing one pull request.**

---

## 1. Environment and workflow

- Repository: `/home/ccbl3/projects/velskins-prelaunch`, trunk `main`. **No remote exists yet**: the founder creates the GitHub repository and pushes `main` before the first ticket runs (§2, P-01). Branches `feat/<ticket-id>-<slug>`, QA fix branches `fix/qa-gate-<n>-run-<k>` ([`../engineering/git-workflow.md`](../engineering/git-workflow.md)).
- Node 22.23.5 (`.nvmrc`), npm, Docker. Local stack: `infra/compose/docker-compose.yml` — **only after E1-01** gives it Velskins names and ports.
- Checks: `npm run check`, `npm run test:changed -- <files>`; the full suite in CI ([`../engineering/ci-cd.md#local-checks`](../engineering/ci-cd.md#local-checks)).
- Agents: up to four Codex agents and one Claude tech lead, run by `velskins-orchestrator` with the prompts in [`../engineering/prompts/`](../engineering/prompts/).

---

## 2. Founder prerequisites — not agent tickets

| ID | Prerequisite | Needed by |
|---|---|---|
| P-01 | GitHub repository for `velskins-prelaunch`, `main` pushed, Actions enabled, branch protection | Every ticket (the cycle pushes and opens PRs) |
| P-02 | Answers to the blocking open questions ([`../open-questions.md`](../open-questions.md) §1–§2) by their "Answer by" dates | The blocked tickets |
| P-03 | A Steam account to sign in with during E1-04, and Velskins' own Steam Web API publisher key (OQ-21) | E1-04, E4-03 |
| P-04 | Cloudflare zone for `velskins.com`, Turnstile site and secret keys | E4-02 go-live, E10-06 |
| P-05 | E-mail provider accounts and DNS authentication for the sending subdomains (PL-OQ-14, PL-OQ-16), seed mailboxes for the seed tests | E7 go-live, E10-06 |
| P-06 | Verified comparison data (PL-OQ-10) | Turning on `comparison.enabled` |
| P-07 | Item renders and their rights (PL-OQ-19) | Images in E5-02, E5-07, E5-08, E5-09 |
| P-08 | Logo files (PL-OQ-11) | E3-03 |
| P-09 | Giveaway 1 rules text, privacy notice and terms (PL-OQ-06, PL-OQ-14) | E4-09, E10-06 |
| P-10 | Social handles and contact address (PL-OQ-18) | Settings, before go-live |
| P-11 | Production host, admin credentials and TOTP, Umami instance, backup storage (PL-OQ-14) | E10-06 |
| P-12 | The exact launch date and time (PL-OQ-03) | Setting `launch.at` |

**A ticket that needs one of these reports `BLOCKED:`, and the tech lead settles it with a registered stand-in** (`AGENTS.md` §4, "Registered stand-ins"), so the ticket carries on; only security, gates and irreversible steps wait for the founder. Every stand-in is replaced before go-live (E10-06).

---

## 3. Model assignment policy

**Every session runs on Opus 5.5 levels as the orchestrator maps them** (the orchestrator gives implementation to the Codex agents and decisions and QA gates to the Claude tech lead). A ticket's **Model** line names Opus 5.5 and a reasoning level:

- **Medium** for contained, fully specified work;
- **High** for identity, sessions, attribution, the export, the draw, or anything spanning several modules;
- **Extra High** is not used in this plan;
- **Low** for routine content and configuration work against a clear spec.

**Escalation rule:** on a second failed attempt at the same ticket or finding, move one level up. A third failure means the ticket is wrong: stop and revisit the plan entry.

---

## 4. Standing rules for every ticket

These are `AGENTS.md` §2–§3, restated because the plan is what an agent reads first. **Violating one fails review.**

1. **Nothing counts a member who is not verified** (Steam sign-in **and** confirmed e-mail).
2. **The SteamID64 is a string from a verified OpenID response**, never a JS `number` (ADR-001).
3. **Attribution is server-side, signed, first touch, immutable; one per referred SteamID64** (ADR-005).
4. **No invented value; no mock-up sample data.** Unset settings hide what depends on them. The one exception is a registered stand-in (`AGENTS.md` §4, "Registered stand-ins"), marked `FOUNDER-INPUT P-NNN` and listed in `docs/open-questions.md` §6.
5. **No Valstara name, domain, colour, font, date, string, URL, asset or ambassador term in a touched file**; removed features leave no dead code.
6. **No non-essential cookie, storage identifier, fingerprinting or third-party request from a rendered page.** The member session cookie and Turnstile are the exceptions (ADR-002).
7. **Copy follows BG** and lives in the copy layer; no literal design values in components (ADR-009).
8. **Turnstile server-side first** on public writes; session-authenticated writes check CSRF; rate limits on all.
9. **E-mail normalised before uniqueness; one verified e-mail per member.**
10. **One e-mail per business key; suppression re-checked at dispatch.**
11. **Tokens stored only as hashes.**
12. **Giveaway entries stamp the rules version and hash; entry never depends on marketing consent.**
13. **A draw is published only when it reproduces.**
14. **No full IP address stored, logged or returned.**
15. **No personal data in analytics events or public responses** (except the chosen public leaderboard name, OQ-19).
16. **The audit log is append-only.** No code sets `disqualified` without a recorded human actor.
17. **Batch caps on every sweep, export and bulk operation; every waiting state has an expiry and a fallback.**
18. **Business logic in server modules; only `src/server/db` issues SQL; third parties only through provider modules.**
19. **Every feature behind its registered flag, flag-off path tested; every configurable value from the settings registry; every input validated with Zod; every error from the closed code set.**
20. **Docs and ADRs update in the same PR; constraints ship with their structure; every ticket is self-contained.**
21. **A UI ticket is built with the Taste Skill, and the Velskins design wins** (rules below).

### Design rules for every UI ticket

*Founder decision 2026-12-15.* A UI ticket is one whose entry carries `**Design skill:** Taste Skill (required)`: E3-01, E3-02, E3-03, E3-05, E5-01 to E5-16 and E9-02.

1. **Load the skill first.** Before any UI work, run `npm run taste-skill -- check` and load `design-taste-frontend` (Claude Code invokes it; Codex opens and reads the linked `SKILL.md`). If it cannot be loaded, report `BLOCKED:` and stop. The workflow is [`../engineering/taste-skill.md`](../engineering/taste-skill.md).
2. **The design is fixed; the skill raises its craft.** Build exactly what the design spec, the mock-up screen it names (as the spec applies it, never its sample data), the Brand Guidelines, the tokens and the copy rules say. Use the skill for what those leave open: spacing, alignment, hierarchy, responsive behaviour, states, the quality of the allowed motion, finish checks.
3. **Order of authority:** standing rules → ticket and design spec (with the mock-up and the founder's note) → Brand Guidelines, tokens and copy rules → answered open questions → the Taste Skill. The skill never overrides the first four.
4. **Never from the skill:** a dealt palette or layout, stock or stand-in images, invented or rewritten copy, fonts outside BG, shader effects, motion beyond design spec §3.4, a section or element the design spec does not have.
5. **Run the skill's finish gate** and keep the report (`.taste-skill/<ticket ID>.md`): gate result, what the skill improved, and every skill rule not applied with the document and section that overrode it. Paste it into the PR body.
6. **Review:** a missing or failing report is a blocker; a deviation from the design spec or BG is a blocker whatever the skill suggested; a skill suggestion that the design spec or BG rules out is never a finding.

---

## 5. Milestones, order and schedule

| Milestone | Epic | Tickets | Gate |
|---|---|---|---|
| 1 Baseline and tooling | E1 | 6 | GATE-1 (with E2) |
| 2 Remove what Velskins does not use | E2 | 8 | GATE-1 |
| 3 Brand foundation | E3 | 5 | GATE-2 (with E4) |
| 4 Content and flows | E4 | 12 | GATE-2 |
| 5 Front-end redesign, page by page | E5 | 16 | GATE-3 |
| 6 Export contract | E6 | 3 | GATE-4 (with E7, E8) |
| 7 E-mails | E7 | 5 | GATE-4 |
| 8 Admin | E8 | 3 | GATE-4 |
| 9 Analytics and SEO | E9 | 2 | GATE-5 |
| 10 Hardening and go-live | E10 | 7 | GATE-5 |

**Register order.** The register lists the tickets that can run now in milestone order, with a gate after each group. **Every blocked ticket sits in one block after E9 and before the E10 audits**, because the orchestrator makes a gate wait for every row before it: a blocked row placed before GATE-1 would hold up all later work. When an open question is answered, its tickets become `auto` where they stand and run as soon as their dependencies are done; GATE-5 audits them together with E9 and the E10 audits. A dependency map written by the tech lead (orchestrator) lets unblocked tickets of one group run side by side; tickets that change the same files never run together.

**Schedule** (recommended; the go-live date is PL-OQ-02, recommended 2027-01-15):

| Week | Dates | Work |
|---|---|---|
| 1 | 2026-12-18 – 12-24 | E1, E2 (unblocked), GATE-1 |
| 2 | 2026-12-28 – 2027-01-03 | E3, E4 (unblocked), GATE-2 |
| 3 | 2027-01-04 – 01-10 | E5 (unblocked), E6-01, E7 (unblocked), E8-01, E9, GATE-3, GATE-4 |
| 4 | 2027-01-11 – 01-15 | Answered tickets, E10 audits, GATE-5, E10-06, E10-07, go-live |

Dependencies inside a group are on each ticket's **Depends on** line.

**E1-01 and E1-02 land together** (founder decision 2026-12-15, E1-01 item 7): E1-01 opens no pull request of its own; E1-02 builds on E1-01's branch, one pull request carries both, and both are done when it merges green. No other E1 or E2 ticket starts before that merge.

---

## 6. QA gates

A gate runs after the listed epics, in a fresh session on `main`, with `03-integrated-qa.md`. **No ticket after a gate starts on a NO-GO.** Each gate is a register row after the last ticket it audits; it audits every ticket row between the previous gate row and itself.

| Gate | After | Model |
|---|---|---|
| 1 | E1 + E2 | Opus 5.5 — High |
| 2 | E3 + E4 | Opus 5.5 — High |
| 3 | E5 | Opus 5.5 — High |
| 4 | E6 + E7 + E8 | Opus 5.5 — High |
| 5 | E9 + E10 and every ticket answered after its group's gate | Opus 5.5 — High |

Gate focus: **1** nothing removed is left behind (routes, tables, flags, copy, tests, docs), the renamed stack collides with nothing; **2** Steam identity, sessions, attribution, the brand layer, the comparison arithmetic; **3** every page against the design spec and BG, a Taste report on every UI ticket, no mock-up sample data, accessibility and privacy; **4** the export against the contract, e-mail suppression and senders, admin authorisation; **5** the whole site as it will go live.

---

# Epics and tickets

## Epic E1 — Baseline and tooling

**Goal:** the copied code runs as a Velskins project under its own names, without the Valstara documents, with its settings in one validated registry, the Steam facts verified and the Taste Skill ready for the UI tickets. *6 tickets.*

**Exit criteria:** `npm run check` and the full suite green on a stack that collides with no other local stack; no `valstara` in package, environment, Compose, CI or deploy names; the Verify-first record exists.

### E1-01 — Rename the project, package, environment and local stack
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** infra
**Milestone:** 1 Baseline and tooling · **Lane:** D · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** — · **Blocked by:** —
**References:** [`../00-valstara-prelaunch-review.md`](../00-valstara-prelaunch-review.md) §2.1, §5 · CI-160, CI-164, CI-165, CI-193, CI-197, CI-212
**Goal:** the project, its environment variables and its local stack carry Velskins names and can never touch a Valstara stack on the same machine.
**Scope in:** package name; environment variable prefix `VALSTARA_*` → `VELSKINS_*`; Compose project name `velskins-prelaunch`; host ports that no Valstara stack uses (PostgreSQL `55432`, app `54321`, Umami `53000` — or others recorded in `infra/ENV.md`); database `velskins_waitlist`; database roles `velskins_*`; image names; test defaults for `TEST_DATABASE_URL`; `.env.example` with placeholders only. Every Compose project name the code, tests and scripts create (for example `valstara-e107-drill-…`, `valstara-e1-06-…`, `valstara-maintenance-smoke-…`, `valstara-e1102-…`) starts with `velskins-prelaunch-`, so the orchestrator's start-up clean-up recognises its own stopped stacks (velskins-orchestrator V-006).
**Scope out:** CI workflows and deploy scripts (E1-03); any behaviour change; copy and content (later tickets); documents (already Velskins).
**Files:** `package.json`, `package-lock.json`, `infra/compose/docker-compose.yml`, `infra/compose/docker-compose.ci.yml`, `infra/compose/docker-compose.production.yml`, `infra/compose/init-umami-db.sh`, `infra/compose/run-app.sh`, `infra/compose/run-migrations.sh`, `infra/compose/assert-stack.mjs`, `infra/backups/postgres-pgbackrest.Dockerfile`, `src/server/config.ts`, `src/server/db/migrations/*.sql` (role names), `test/helpers/*`, test files that default `TEST_DATABASE_URL`, `infra/ENV.md`, `.env.example` (new), `.gitignore`.
**Build:** Until the rename is done, start no Compose stack and run no test that uses the database: before it, both address Valstara's dev stack and database on this machine (velskins-orchestrator V-007). Never start, stop or address a `valstara-*` stack. Rename as above. **The copied migrations have never run against a Velskins database**: rename the `valstara_app` role and other names inside them in place, and from this ticket's merge on the forward-only rule applies (`../data/model.md#migrations`). Every default that pointed at port 5434 or the `valstara` user points at the new defaults. `.env.example` lists every variable `src/server/config.ts` reads, each with an empty value or a clearly fake placeholder and a one-line comment.
**Security:** no real value in `.env.example`; no secret in a test default (local-only strings stay obviously fake).
**Acceptance criteria:**
- `grep -ri valstara package.json infra/compose src/server/config.ts src/server/db/migrations test/helpers .env.example infra/ENV.md` returns nothing.
- `docker compose -f infra/compose/docker-compose.yml config` shows project `velskins-prelaunch`, the new ports and database, and no name, volume, network or host port that a Valstara stack on this machine uses (`valstara-*` names; ports `5434`, `55434`, `4321`, `3000`, `8080`), checked by `test/compose-names.test.mjs` (evidence in the PR). The founder checks after the merge that the new stack and Valstara's run side by side.
- Every variable in `src/server/config.ts` is in `.env.example` and `infra/ENV.md`, and the config test fails if one is missing.
**Tests:** `test/config.test.ts` (extended: `.env.example` covers the schema) · `test/compose-names.test.mjs` (new: project name, ports, database and role names).
**Founder decisions (2026-12-15):**
1. **E1-01 renames, in the deploy, rollback, backup and monitoring scripts, exactly the identifiers that must match what E1-01 renames; E1-03 renames everything else in them.** In `infra/deploy/*.sh`, `infra/backups/*.sh`, `infra/backups/pgbackrest.conf` and `infra/monitoring/*`, E1-01 changes only: the environment variables (`VALSTARA_*` → `VELSKINS_*`), the database `velskins_waitlist` and roles `velskins_*`, the pgBackRest stanza, image names, and every Compose project or volume name a script creates or uses to address an E1-01 stack (for example `infra/monitoring/oom-watch.sh`'s production project, and `infra/backups/restore-drill.sh`'s repository volume, which becomes `velskins-prelaunch_pgbackrest-repository` so the drill can never read Valstara's dev-stack volume; projects the drills create start with `velskins-prelaunch-`). Systemd unit files, `valstara-run`, `/etc/valstara`, `/var/lib/valstara`, Docker labels, scratch and candidate container names, domains and workflows stay for E1-03. Where `infra/ENV.md` names one of E1-03's artefacts, it gives the `velskins-*` name E1-03's scope sets. E1-01 also runs `test/deploy.test.mjs`, `test/production-infrastructure.test.mjs` and `test/oom-watch.test.mjs` and reports their results in the PR.
2. **The two e-mail sending subdomains stay as they are until E7-01; E1-01 neither renames them nor changes how they are validated.** `send.valstara.com` and `mail.valstara.com` (and host names ending in them) are left unchanged in `src/server/config.ts`, `infra/compose/*`, `test/helpers/*`, `.env.example` and `infra/ENV.md`, because the Velskins subdomains are open (PL-OQ-14) and E7-01 sources them from `email.transactionalDomain` and `email.broadcastDomain`. The bare domain becomes `velskins.com` (BG §2.5). The first acceptance criterion reads: `grep -rhoiE '[a-z0-9._-]*valstara[a-z0-9._-]*' package.json infra/compose src/server/config.ts src/server/db/migrations test/helpers .env.example infra/ENV.md | grep -viE '(send|mail)[.]valstara[.]com$'` returns nothing.
3. **E1-01 renames, in `.github/workflows/pr.yml`, exactly the two identifiers that must match what E1-01 renames; every other workflow name stays for E1-03.** E1-01 changes only: the `test` job's `VALSTARA_APP_DB_PASSWORD: valstara-app-local-only`, which becomes `VELSKINS_APP_DB_PASSWORD: velskins-app-local-only` (`src/server/db/run-migrations.ts` reads the renamed variable, and `test/config.test.ts`'s complete-inventory test requires every workflow key in `infra/ENV.md`, where the first acceptance criterion forbids the old name); and the install marker `node_modules/.valstara-lock-checksum`, which becomes `node_modules/.velskins-lock-checksum` to match `infra/compose/run-app.sh` and `infra/compose/run-migrations.sh`. The CI PostgreSQL service's user, password and health check, the workflow's `TEST_DATABASE_URL`, `.github/workflows/main-image.yml` and every other workflow name stay for E1-03. Neither the inventory test nor the first acceptance criterion is relaxed. This narrows item 1's "workflows stay for E1-03" by these two identifiers only.
4. **E1-01 renames every Valstara name in `test/helpers/*` except eight names the helpers must share with code that E1-01 does not own; the first acceptance criterion exempts exactly those, by file.** In `test/helpers/*`, E1-01 renames the database user and passwords, `VALSTARA_APP_DB_PASSWORD`, the `valstara_app` role, the per-test database prefixes (`valstara_age13_`, `valstara_price_audit_`, `valstara_partner_audit_`, `valstara_landing_`, `valstara_e1176_`, and the `valstara_age13_*` names in `test/waitlist-age-rendered.test.mjs` and `test/waitlist-age-browser.test.mjs`) to `velskins_*`, the temporary-directory prefixes (`valstara-price-fixture-`, `valstara-price-run-`, `valstara-trust-ledger-fixture-`) to `velskins-*`, the separator `VALSTARA_LISTENING_PORTS` to `VELSKINS_LISTENING_PORTS`, the container owner labels `com.valstara.test-owner.*` to `com.velskins.test-owner.*` (so a Velskins test run never removes a Valstara test container; item 1's "Docker labels" covers only the script files it names), the fixture title `Valstara Warteliste` to `Velskins Warteliste`, and the word Valstara in comments. These stay until the ticket named: `valstara-theme` in `site-theme.mjs` (the key `src/islands/theme-toggle.ts` writes and the privacy pages name; E2-08); `valstara-prices.json` and `valstaraPrices` in `price-fixture-site.mjs` (`config/valstara-prices.json`; E2-01); `valstara-signup-form` in `motion.mjs` and `price-audit.mjs`, and `valstara-leaderboard` in `redesign-motion.mjs` (custom element names in `src/islands/`); `x-valstara-flag-generation` in `landing-render.mjs` (a response header `infra/cloudflare/assert-edge.mjs` also reads); `Valstara` in `partner-copy-audit.mjs`'s proper-noun list (the partner copy still says Valstara; E4-06, E5-15). No ticket yet renames the custom element names or the `x-valstara-*` headers; E1-01 does not, and lists them as a follow-up in its PR. Every environment key stays in scope and the complete-inventory test is unchanged. The first acceptance criterion reads: `grep -rhoiE '[a-z0-9._-]*valstara[a-z0-9._-]*' package.json infra/compose src/server/config.ts src/server/db/migrations .env.example infra/ENV.md | grep -viE '(send|mail)[.]valstara[.]com$'` returns nothing, and `grep -roiE '[a-z0-9._-]*valstara[a-z0-9._-]*' test/helpers | grep -viE '(send|mail)[.]valstara[.]com$' | grep -vxE 'test/helpers/(site-theme[.]mjs:valstara-theme|price-fixture-site[.]mjs:(valstara-prices[.]json|valstaraPrices)|(motion|price-audit)[.]mjs:valstara-signup-form|redesign-motion[.]mjs:valstara-leaderboard|landing-render[.]mjs:x-valstara-flag-generation|partner-copy-audit[.]mjs:Valstara)'` returns nothing.
5. **E1-01 renames the local restore drill's scratch names and clean-up selectors, so the drill can never create, find or remove a Valstara resource; the R2 restore drill's scratch names stay for E1-03.** In `infra/backups/restore-drill.sh`, E1-01 changes the scratch volume and container prefix `valstara-backup-restore-` to `velskins-backup-restore-` (where the names are set and in the start-up clean-up's `name=^…` filter) and the scratch label `valstara.backup-restore-scratch=true` to `velskins.backup-restore-scratch=true` (where the volume is created and in the clean-up filter). In both drills the `com.docker.compose.project` label names a project the drill creates, so under item 1 it already becomes `velskins-prelaunch-backup-drill` and `velskins-prelaunch-r2-restore-drill`. `infra/backups/r2-restore-drill.sh` runs only on the production host, where no Valstara stack exists, so its scratch container, volume and network names and its `valstara.r2-restore-scratch` label stay for E1-03. This narrows item 1's "Docker labels, scratch and candidate container names … stay for E1-03" by the local drill's names only. Once the rename is done and the renamed stack is up, E1-01 runs `test/backups.test.mjs` and reports its result in the PR.
6. **The inherited `npm run check` failures that E1-01's rename did not cause each go to their real owner; no gate is loosened and E1-01 does not fix them.** The Prettier failures in `AGENTS.md` and `README.md` are fixed by the tech lead in a formatting-only change on `main`; the `velskins-prelaunch` branches take it in when they are brought up to date with `main`. `scripts/ci/language-check.ts` (run by `scripts/ci/app-build.mjs`) reads `docs/translations/<language>`, which no longer exists: E1-02 repairs it under its own scope, like every other script that reads a missing path under `docs/`. `npm run security` (`scripts/ci/security-gates.mjs`) requires a Turnstile processor disclosure in `docs/legal/compliance.md` and Valstara's founder legal-review waiver `docs/architecture/adr/030-founder-legal-review-risk-acceptance.md`, which Velskins does not have: the founder gives Velskins' own decision on how Cloudflare Turnstile is disclosed and whether a lawyer reviews it (PL-OQ-14 (d)), the tech lead records it, and E1-02 points the gate at that record. Until then the security gate stays red and is listed in E1-02's PR with PL-OQ-14 as its owner; nobody writes a stand-in disclosure or waiver, copies Valstara's, or changes what the gate checks. E1-01 lists all three in its report with these owners.
7. **E1-01 and E1-02 land together, in one pull request, merged only when every check is green.** E1-01's acceptance criteria are met on its branch, but the full suite and `npm run check` still fail on inherited documents and fixtures that E1-02 repairs, and E1-02 needs E1-01's renamed stack. So E1-01 finishes on `feat/E1-01-rename-the-project-package-environment-and-local` with its work committed, its results and the remaining failures (with their owners, item 6) recorded in its report, and opens no pull request of its own. E1-02 branches from that branch's head, does exactly its own scope, and its pull request carries both tickets: the PR body gives each ticket's ID, title and acceptance-criteria evidence, and the PR merges only with every check green. Both tickets are marked done when that PR merges. No other E1 or E2 ticket starts before then. This replaces, for these two tickets only, "one ticket per PR" (`AGENTS.md` §8); every other rule, test and gate applies unchanged.
8. **Velskins discloses Cloudflare Turnstile in the founder's own wording, approved now, with a lawyer's review waived only until go-live; the security gate reads that record.** The founder supplies the disclosure wording (no agent drafts it, and nothing is copied from Valstara); the tech lead records it in `docs/legal/compliance.md` under a Cloudflare Turnstile processor disclosure heading, with the founder's waiver stated as "not reviewed by a lawyer; review required before go-live", and records the answer to PL-OQ-14 (d) in `docs/open-questions.md`. E1-02 points `scripts/ci/security-gates.mjs` and `scripts/ci/privacy-allowlist.json` at that record in place of Valstara's ADR-030 and its outcome string; every other condition the gate checks (legal basis, processor storage key, origin, area and scope, no site fingerprinting API, processor role, the IP, TLS and user-agent signals) stays unchanged. *(founder decision 2026-12-15, PL-OQ-14)* **Amended 2026-12-16 (founder decision, D-007 option A):** at the founder's request an agent drafted the disclosure wording from Cloudflare's Turnstile Privacy Addendum and the storage the site's own rendered-page checks observe, and the founder approved it as written, as their own wording, on 2026-12-16 (commits 5713bd8, 7c09f02). This replaces "no agent drafts it" for this disclosure only; nothing is copied from Valstara. The record in `docs/legal/compliance.md#cloudflare-turnstile-processor-disclosure` is the record E1-02 points the gate at.
**Named test rewrite (founder-authorised 2026-12-15):** `test/deploy.test.mjs`, `test/production-infrastructure.test.mjs`, `test/oom-watch.test.mjs`: expected image, project, variable, database and stanza names change from the Valstara names to the Velskins names; every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-15):** `test/ci-pipeline.test.mjs`, "the suite runs once, sharded, against disposable PostgreSQL services": the counted install marker changes from `.valstara-lock-checksum` to `.velskins-lock-checksum`, still exactly once; every other assertion stays. E1-01 runs this test and reports its result in the PR.
**Named test rewrite (founder-authorised 2026-12-15):** `test/container-owner.test.mjs` (the four expected labels become `com.velskins.test-owner.*`), `test/listen-port.test.mjs` (the stubbed separator becomes `VELSKINS_LISTENING_PORTS`), `test/language-layer.test.mjs` (the expected title becomes `Velskins Warteliste`): only the renamed literal changes; every other assertion stays. E1-01 runs these three tests and reports their results in the PR.
**Named test rewrite (founder-authorised 2026-12-15):** `test/backups.test.mjs`, "the pgBackRest drill creates encrypted full and differential backups, archives WAL, and restores known rows": the leftover-container filter becomes `name=^velskins-backup-restore-` and the leftover-volume filter `label=velskins.backup-restore-scratch=true`; every other assertion stays. E1-01 runs this test and reports its result in the PR.
**Docs:** update `infra/ENV.md` (names, and its four links to Valstara documents that no longer exist: point each at the Velskins document that holds the fact, or remove it), [`../architecture/overview.md`](../architecture/overview.md) (stack names).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E1-02 — Make the full suite green without the Valstara documents
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** testing
**Milestone:** 1 Baseline and tooling · **Lane:** D · **Status:** todo · **Effort:** L · **Review:** standard
**Depends on:** E1-01 · **Blocked by:** —
**References:** [`../00-valstara-prelaunch-review.md`](../00-valstara-prelaunch-review.md) §2 · CI-181, CI-211, CI-212
**Goal:** a true baseline: the copied behaviour passes its own tests on the renamed stack, now that `docs/` holds the Velskins documents instead of Valstara's.
**Scope in:** every test or script that reads a file under `docs/` that no longer exists (for example `docs/api/README.md`'s Valstara code list, `docs/brand/tokens.md`, `docs/features/price-index.md`, `docs/data/model.md` sections): point it at the Velskins document that now holds the fact, or, where the fact is Valstara-only and its feature is removed by an E2 ticket, move the expected values into a fixture under `test/fixtures/legacy/` that the removing ticket deletes. Record the suite result.
**Scope out:** removing features (E2); changing behaviour; weakening any assertion.
**Files:** `test/**` (the files that read `docs/`), `scripts/ci/*.ts|mjs` that read `docs/`, `test/fixtures/legacy/` (new), `docs/testing/strategy.md` (baseline record).
**Build:** List every file that reads `docs/**` (`grep -rn "docs/" test scripts`). For each, decide per the rule above; a move to `test/fixtures/legacy/` names the E2 ticket that deletes it in a comment (`// removed by E2-01`).
**Security:** —
**Acceptance criteria:**
- The full suite (`npm test`) passes on the renamed local stack, or every failure is listed in the PR with its cause and the ticket that owns it (no failure is fixed by weakening a test).
- No test reads a path under `docs/` that does not exist (a test asserts it).
- Each of the six assertion failures in the review's §2.2 is fixed at its cause or listed in the PR as a finding for the ticket that owns it.
- Each file in `test/fixtures/legacy/` names its removing ticket.
**Tests:** `test/docs-references.test.mjs` (new: every `docs/` path read by a test or script exists).
**Founder decisions (2026-12-16):**
1. **A legacy fixture may also hold Valstara-only expectations for copied behaviour that a later ticket named in the plan replaces or removes, not only for a feature an E2 ticket removes.** Where a test or script checks copied behaviour against a Valstara document that no longer exists, or whose path now holds the Velskins target-state document (such as `docs/brand/tokens.md`), and a later ticket's entry or the change-inventory row it cites replaces or removes that behaviour (for example E3-01 for the palette in `test/tokens.test.mjs`, E4-07 for the Valstara rules version in `test/giveaway-rules.test.ts`, E6-02 for the Valstara attribution export in `test/attribution-export.test.ts`), E1-02 moves the expected values into `test/fixtures/legacy/` exactly as for an E2-removed feature. The values are copied verbatim from the deleted document at the baseline commit `7b80e2a`, never derived from the code under test; only the values a test asserts are moved; no assertion is dropped or loosened. Each fixture names the ticket that deletes it in a comment (`// removed by E3-01`); that ticket deletes the fixture together with the test it rewrites or removes, and E10-05's scan fails on any fixture still left. If no ticket in the plan replaces or removes the behaviour, E1-02 makes no fixture for it and stops with BLOCKED. Nothing else changes: the combined E1-01 + E1-02 pull request still merges only with every check green (E1-01 item 7). *(accepted under the standing rule for questions the documents settle)*
2. **E1-02 retires the snapshot checksum test for the deleted Valstara design canvas and keeps the shipping-source guard.** CI-222 removed `docs/design/redesign-2026-11` (class REMOVE: its tests go with it, `docs/change-inventory.md`), but `test/redesign-snapshot.test.mjs` still checks that deleted snapshot's `SHA256SUMS`, `index.html` and two renders. The snapshot was a Valstara design reference that no shipping code uses, so the check covers no behaviour and no later ticket owns it. E1-02 deletes only that test and the import it alone used; it restores no snapshot file, writes no fixture and no new checksum, and keeps "shipping source has no reference to the design snapshot" unchanged. This applies to that one test only: any other test that reads a CI-222 path and checks code in `src/` (such as the icon-sheet read in `test/interface-primitives.test.mjs`) is classified under item 1. *(accepted under the standing rule for questions the documents settle)*
3. **E2-08 owns the storefront port checklist that `test/e11-07-port-checklist.test.ts` checks, and deletes its legacy fixture.** The checklist was Valstara's list of content pages to copy into its own storefront at launch (the "Port checklist" and the "E11-07 source-to-target reconciliation" in `docs/brand/tokens.md` at `7b80e2a`). Velskins hands the main platform only the two export files ([ADR-012](../architecture/adr/012-export-contract.md); this plan's header), so no content is ported and the checklist is Valstara-only; it goes with the rest of Valstara's store hand-over in E2-08. E1-02 moves only the values that the test "the checklist maps every portable Markdown source to one known storefront route and back" reads from that document into a fixture under `test/fixtures/legacy/` marked `// removed by E2-08`, copied verbatim from `docs/brand/tokens.md` at `7b80e2a`, points that test at the fixture, and drops or loosens no assertion; it does not point the test at the current `docs/brand/tokens.md` (item 1). The file's other tests are not covered by this item: the two that read `docs/ops/launch-cutover.md` are classified under item 1 on their own. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
4. **E2-08 owns the route-disposition table that "every source page and API route has a recorded cutover disposition" checks, and deletes the test with its legacy fixture.** The test in `test/e11-07-port-checklist.test.ts` asserts that every page and API route under `src/pages` is named in Valstara's store-launch cutover table (`docs/ops/launch-cutover.md`, deleted). That table was part of Valstara's store hand-over, which E2-08 removes; Velskins hands over only the two export files ([ADR-012](../architecture/adr/012-export-contract.md)), and E10-06's runbook (CI-200) is a new Velskins document, not this table. E1-02 copies verbatim from `docs/ops/launch-cutover.md` at `7b80e2a` only the route names the test looks for (each backticked route as it appears there), puts them in a fixture under `test/fixtures/legacy/` marked `// removed by E2-08`, points the test at the fixture, and keeps every assertion and the route-name mapping unchanged. Removing a route before E2-08 lands needs no change to the fixture; the register runs E2-08 before any ticket that adds a page. E2-08 deletes the test and the fixture together, so none is left for E10-05's scan. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
5. **The image-closure test reads the operator's flag command from `infra/ENV.md`, where E1-02 records it.** "every production source entry point loads only files the runtime image copies" in `test/production-image-entry-closure.test.mjs` read the flag command line from Valstara's `docs/ops/runbook.md`, which no longer exists; E10-06 writes the Velskins runbook only after E10-05. The command is kept behaviour (`src/server/flags/cli.ts`, run inside the production maintenance image), so it is a fact a Velskins document holds, not a fixture. E1-02 adds a "Production flag command line" section under "Production host" in `infra/ENV.md` holding the command from `docs/ops/runbook.md` at `7b80e2a` with only the names E1-01 already renamed (`velskins-run`, `VELSKINS_IMAGE`, `VELSKINS_RELEASE`, the `velskins-prelaunch-production-maintenance-1` container, `infra/compose/docker-compose.production.yml`), the line `maintenance node ./src/server/flags/cli.ts set leaderboard.public off --actor <operator>` unchanged, and the note that `list` in place of the last line's arguments reads every flag. The test reads `infra/ENV.md` in place of `docs/ops/runbook.md`; its comments name `infra/ENV.md`; the expected entry list and every assertion stay unchanged. E10-06 adds its runbook back to what the test reads (E10-06 item 2). *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
6. **A transitional document, `docs/features/code-registry.md`, records the flag registry as it is in code, and the exact-registry test reads it until the code equals the Velskins flags table.** "the code registry declares exactly the eighteen documented keys and defaults" in `test/flags.test.ts` compares `src/server/flags/registry.ts` with a documented table; `docs/features/README.md` now holds the Velskins target registry (two defaults still "per PL-OQ-13" and "per PL-OQ-04", new keys not yet in code, removed keys still in code), so it cannot be that table yet, and no single ticket removes the copied registry. E1-02 creates `docs/features/code-registry.md`, marked transitional and pointing to `docs/features/README.md` as the target, with the table rows copied verbatim from `docs/features/README.md` at `7b80e2a` (the eighteen rows the test's row pattern matches, in order), and points the test at it, keeping the row pattern, the count and every assertion. `docs/features/README.md` gains one line pointing to it. Every later ticket that adds, removes or changes the code default of a flag updates `docs/features/code-registry.md` and the count in that test's assertion and name in the same change, and changes no other assertion. The flag-changing ticket whose change leaves the code registry identical to the Velskins flags table, key for key and default for default, points the test back at `docs/features/README.md` and deletes `docs/features/code-registry.md` and the pointer line in the same change. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
7. **E2-07 owns the reviewed translation rows behind "every installed [language] copy key matches the reviewed translation", under every answer to PL-OQ-04.** E1-02 copies verbatim from `docs/translations/<language>/` at `7b80e2a` only the reviewed copy rows that test in `test/installed-language-copy.test.mjs` reads, puts them in fixtures under `test/fixtures/legacy/` marked `// removed by E2-07`, points the test at them, and keeps every assertion. E2-07 deletes these fixtures whether it removes the language layer or keeps languages (E2-07 item 1). This decides nothing about which languages the site keeps. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
8. **E2-07 owns the reviewed document bodies behind "installed [language] documents preserve the complete reviewed copy", under every answer to PL-OQ-04.** As item 7: E1-02 copies verbatim from `docs/translations/<language>/` at `7b80e2a` only the document text that test reads, into fixtures under `test/fixtures/legacy/` marked `// removed by E2-07`, points the test at them and keeps every assertion; E2-07 deletes them under every answer (E2-07 item 1). *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
9. **E2-07 owns both sides of "every reviewed [language] email translation agrees with its copy-module entry", under every answer to PL-OQ-04.** As item 7: E1-02 copies verbatim from `docs/translations/<language>/` at `7b80e2a` only the reviewed e-mail rows and copy-module rows that cross-check reads, into fixtures under `test/fixtures/legacy/` marked `// removed by E2-07`, points the test at them and keeps every assertion. E2-07 deletes them under every answer (E2-07 item 1); the E7 tickets that own individual templates do not take over this cross-check. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
10. **E2-07 owns the English source headers that `checkTranslationSources` in `scripts/ci/language-check.ts` reads during the build, under every answer to PL-OQ-04.** E1-01 item 6 gives E1-02 the repair of the build's read of the deleted `docs/translations/<language>/`. E1-02 copies verbatim from each Markdown file there at `7b80e2a` (except `README.md` and `forbidden.md`, which the check skips) only its `- Source: … (English blob …)` header line, into a fixture tree under `test/fixtures/legacy/` that keeps each file's relative path and is marked `// removed by E2-07` in its README; points `checkTranslationSources` at that tree; and changes nothing else in the check. "the source check rejects stale English blobs for installed, unlisted copy" in `test/language-layer.test.mjs` plants its header at the new path, with every assertion unchanged. A recorded blob that no longer matches its English source is the stale-translation failure the check exists to catch: E1-02 does not update the recorded blob, and lists the failure in the PR with its owner. E2-07 deletes the fixture tree under every answer (E2-07 item 1). The check is not retired here. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
11. **The stale-source diagnostic in `test/language-layer.test.mjs` names the fixture file the check now reads; the check itself is unchanged.** Item 10 both freezes `checkTranslationSources` apart from its read location and keeps the test's assertions unchanged, but the check reports the path it reads (`scripts/ci/language-check.ts`), so the expected message cannot stay `docs/translations/de/copy/layout.md`. In "the source check rejects stale English blobs for installed, unlisted copy", only the expected path in the rejection pattern changes, to `test/fixtures/legacy/translation-source-headers/de/copy/layout.md`; the check is not made to report the deleted path, and nothing else in the check or the test changes. *(accepted under the standing rule for questions the documents settle)*
12. **The tech lead fixes the inherited semver advisory on `main`; E1-02 changes no dependency and takes the fix by merging `main`.** `npm run security` fails on advisory 1253088 for `semver@7.8.5`, which `main` locks too; semver 7.8.6 is a non-breaking patch release. As for the inherited Prettier failures (E1-01 item 6), the tech lead lands a lockfile-only update of `semver` to 7.8.6 on `main` (no `package.json` change, no allowlist entry), and E1-02 merges `origin/main` once it lands. E1-02 does not edit `package-lock.json`, `package.json` or `scripts/ci/dependency-allowlist.json`; until the fix is on `main`, its PR lists the failure with the tech lead as owner. The combined pull request still merges only with every check green (E1-01 item 7). *(accepted under the standing rule for questions the documents settle)*
**Named test rewrite (founder-authorised 2026-12-16):** `test/redesign-snapshot.test.mjs`, "the founder-reviewed prototype and both renders match the snapshot hashes": deleted, because CI-222 removed the snapshot it checked (item 2); "shipping source has no reference to the design snapshot" stays unchanged.
**Named test rewrite (founder-authorised 2026-12-16):** `test/flags.test.ts`, "the code registry declares exactly the eighteen documented keys and defaults": reads `docs/features/code-registry.md` until the code registry equals the Velskins flags table (item 6); each flag-changing ticket updates only the expected count in its assertion and its name; the row pattern, the boolean check, the exact comparison and the retired-flag check stay unchanged.
**Named test rewrite (founder-authorised 2026-12-16):** `test/language-layer.test.mjs`, "the source check rejects stale English blobs for installed, unlisted copy": the expected path in the rejection pattern changes from `docs/translations/de/copy/layout.md` to `test/fixtures/legacy/translation-source-headers/de/copy/layout.md`, the file the check reads after item 10; the first-pass acceptance, the rejection itself and the "stale English source blob for src/copy/layout.ts" text stay unchanged (item 11).
**Docs:** [`../testing/strategy.md#baseline`](../testing/strategy.md#baseline) records the result.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E1-03 — Rename CI workflows, the image and the deployment scripts
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** infra
**Milestone:** 1 Baseline and tooling · **Lane:** D · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E1-01 · **Blocked by:** —
**References:** CI-198, CI-199 · brief rule 8 (hosting out of scope)
**Goal:** CI and the deployment structure keep their shape with Velskins names, and point at nothing that belongs to Valstara.
**Scope in:** `.github/workflows/pr.yml`, `.github/workflows/main-image.yml` (image `ghcr.io/<owner>/velskins-prelaunch`, owner from the repository, no hard-coded Valstara owner); systemd units `infra/**/systemd/valstara-*` → `velskins-*` (files renamed); `infra/deploy/deploy.sh`, `infra/deploy/rollback.sh`, `infra/backups/*.sh`, `infra/firewall/*`, `infra/monitoring/*`, `infra/cloudflare/*.mjs` names and domains (`velskins.com`); bucket and path names become variables documented in `infra/ENV.md`.
**Scope out:** choosing a host or provider (PL-OQ-14); creating any account, secret or remote.
**Files:** as listed in Scope in.
**Build:** rename only; every value that names an account, a host, a zone or a bucket is read from the environment, with a placeholder in `.env.example`.
**Security:** no secret, account ID, zone ID or host address in the repository.
**Acceptance criteria:**
- `grep -ri valstara .github infra` returns nothing.
- `pr.yml` runs green on a pull request in the new repository (evidence: the run link).
- Every environment value the scripts read is in `infra/ENV.md` and `.env.example`.
**Tests:** `test/ci-pipeline.test.mjs` (updated names) · `test/infra-names.test.mjs` (new: no Valstara names in `.github/` and `infra/`).
**Founder decisions (2026-12-15):**
1. **E1-01 has already renamed the identifiers these scripts share with the stack; E1-03 renames the rest, and the two sending subdomains wait for E7-01.** The acceptance criterion reads: `grep -rhoiE '[a-z0-9._-]*valstara[a-z0-9._-]*' .github infra | grep -viE '(send|mail)[.]valstara[.]com$'` returns nothing.
**Founder decisions (2026-12-17):**
2. **E1-03 renames the two response headers that `infra/cloudflare/assert-edge.mjs` reads at both ends: `X-Valstara-Release` becomes `X-Velskins-Release` and `X-Valstara-Flag-Generation` becomes `X-Velskins-Flag-Generation`.** The acceptance criterion requires the edge check to name neither old header, and renaming only the reading side would make the check look for headers the site no longer sends. So E1-03 also renames them where the site sets them: `src/server/release-header.ts` (`releaseHeaderName`), `src/server/cache/landing.ts` (`landingCacheVary`), `src/pages/index.astro`, and the price routes that still set the header until E2-01 deletes them (`src/server/prices/hub-route.ts`, `src/server/prices/price-index-route.ts`, `src/pages/prices/[service]/[country].astro`). Header values, caching and every other behaviour stay the same. In `test/landing-rendered-page.test.mjs`, `test/landing-themes.test.mjs`, `test/price-pages-rendered.test.mjs` and `test/helpers/landing-render.mjs`, only the spelled-out header name changes; every assertion stays. E1-03 runs those tests, `test/release-header.test.ts` and `test/e12-05-cloudflare.test.mjs`, and reports their results in the PR. The other `x-valstara-*` headers and the `valstara-*` custom element names have the owners listed under E10-05. *(decided by the tech lead: settled by this entry's acceptance criterion and Build ("rename only"), plan §4 rule 5 and `AGENTS.md` §3 rule 20)*
3. **Item 2 stands as written: E1-03 renames only the two response headers in the site files it names, and plan §4 rule 5 binds what E1-03 changes, not other tickets' leftovers in those files.** In `src/pages/index.astro`, the price routes and pages, and the four named tests, E1-03 changes only the spelled-out header names. It leaves the `:global(valstara-signup-form)` selectors, `prices.valstara_comparison` and every other `valstara` name in those files exactly as they are, because their owners are already set: E10-05 item 1 (custom elements and other `x-valstara-*` headers, with E4-02, E5-02, E5-13, E2-01, E2-07, E2-08, E5-09 and E8-01 named there), E1-01 item 4, E2-01 (the price routes and pages, with `prices.valstara_comparison`), E2-08 and E7-01 (the two sending subdomains, item 1). The PR lists every such leftover in a touched file, with its owner, under follow-ups. No exception is added to any scan or test. *(accepted under the standing rule for questions the documents settle)*
4. **E1-03 applies "bucket and path names become variables" and the Build sentence as written, and keeps CI-199's structure.** (a) Zone and site: `infra/cloudflare/zone.mjs`, `infra/cloudflare/assert-edge.mjs` and `infra/cloudflare/assert-live-privacy.mjs` read the zone name and the site origin from the environment (`SITE_ORIGIN` and one zone-name variable), with no built-in domain and no default; every host they probe or address (`www.`, the TLS server name and `Host` header in the origin probe) is derived from those values; a script with a value missing refuses to run. (b) Host paths: the existing variables that already carry a default (`DEPLOY_AUDIT_FILE`, `OOM_WATCH_STATE_DIR`) keep it, renamed to `/var/lib/velskins/…`; `/etc/valstara/production.env` becomes `/etc/velskins/production.env`, and the systemd units' paths (`/opt/valstara/prelaunch/…`, `/usr/local/sbin/valstara-run`) are renamed in place, because a systemd unit cannot read a variable for them. No new path variable is added. (c) In-bucket key prefixes (`erasure-ledger/` and the pgBackRest repository path) stay fixed: they name no account, host, zone or bucket, and the bucket names themselves are already read from the environment. (d) Every reference to `valstara-run` becomes `velskins-run`; installing the runner on the host is host provisioning, out of scope here (PL-OQ-14) and covered by E10-06. Every variable read is in `infra/ENV.md` and `.env.example` with a placeholder (third acceptance criterion). *(accepted under the standing rule for questions the documents settle)*
5. **E1-03 updates the tests that open a file it renames or assert a name it renames, and records `test/infra-names.test.mjs` in the shard timing table.** It adds the measured time of `test/infra-names.test.mjs` to `scripts/ci/shard-timings.json` (required by `test/ci-sharding.test.mjs` for every discovered test) and changes no other entry. *(accepted under the standing rule for questions the documents settle)*
**Named test rewrite (founder-authorised 2026-12-17):** `test/origin-firewall.test.mjs` 'the systemd unit runs the script after Docker and again when Docker restarts' and `test/oom-watch.test.mjs` (the unit paths it opens and 'the timer runs the watch every minute through valstara-run'): only the opened file paths and the expected unit, path and runner names change from `valstara` to `velskins`, following item 4. In `test/e12-05-cloudflare.test.mjs` and `test/production-infrastructure.test.mjs`, only spelled-out names E1-03 renames change, and the tests supply the zone and site values item 4 makes required. Every other assertion in these files stays unchanged; the PR lists each rewritten test.
**Founder decisions (2026-12-17, D-018):**
6. **E1-03 renames the origin firewall's iptables chain `VALSTARA-ORIGIN` to `VELSKINS-ORIGIN` in `infra/firewall/origin-firewall.sh`, and updates only the spelled-out chain name in the firewall test.** The amended scan (item 1) matches the chain name, the Build is "rename only", item 5 covers tests that assert a name E1-03 renames, and `infra/ENV.md` already documents the chain as `VELSKINS-ORIGIN`. The chain is created, flushed, filled and jumped to through the same `$chain` variable, so no rule changes. *(accepted under the standing rule for questions the documents settle)*
**Named test rewrite (founder-authorised 2026-12-17, D-018):** `test/origin-firewall.test.mjs` 'the firewall admits exactly the Caddyfile IPv4 ranges, then drops, on 80 and 443 of the default interface' and 'IPv6 is filtered with the IPv6 ranges when Docker publishes over IPv6, and skipped when it does not': only the chain name in the expected command strings changes from `VALSTARA-ORIGIN` to `VELSKINS-ORIGIN`, following item 6. The exact rule lists and their order, the flush-before-rebuild check, the two `DOCKER-USER` jumps, the IPv6 rules and the range-count message stay unchanged; the PR lists both rewritten tests.
**Docs:** [`../engineering/ci-cd.md`](../engineering/ci-cd.md), `infra/ENV.md`.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E1-04 — Verify first: Steam OpenID, profile data and limited accounts
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** verification
**Milestone:** 1 Baseline and tooling · **Lane:** A · **Status:** todo · **Effort:** S · **Review:** human
**Depends on:** — · **Blocked by:** — (needs P-03; Mode `manual`: a person with a Steam account runs it)
**References:** [TD §17, §21] · main OQ-21 · CI-009, CI-011
**Goal:** record, before E4-01 and E4-03 are built, how Steam OpenID 2.0 and the Steam Web API actually behave for Velskins.
**Scope in:** a sign-in round trip against `https://steamcommunity.com/openid/login` from a local build of a minimal test page (not committed to the site): the exact `openid.*` parameters returned, the `check_authentication` response, the claimed-ID format, nonce format and lifetime; with Velskins' own key, what `ISteamUser/GetPlayerSummaries` returns for a public and a private profile, and which signal (if any) identifies a limited account; rate limits stated by Steam.
**Scope out:** building the sign-in (E4-01); deciding OQ-21.
**Files:** `docs/verification/VF-01-steam-openid.md` (new), `docs/verification/VF-02-steam-profile-and-limited-accounts.md` (new).
**Build:** Run the checks; record raw responses with every personal value replaced by a fake of the same shape; state each finding as "verified", "not verified" or "contradicts TD".
**Security:** no key, token or real SteamID64 in the records.
**Acceptance criteria:**
- VF-01 records the OpenID request and response fields, the verification call and its result, and the claimed-ID regular expression E4-01 will use.
- VF-02 records the profile fields available, their visibility rules, and whether a limited account can be detected with Velskins' key; if not, it says so (input to OQ-21).
**Tests:** None (verification record).
**Docs:** [`../verification/README.md`](../verification/README.md) index.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E1-05 — The settings registry in validated configuration
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** platform
**Milestone:** 1 Baseline and tooling · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E1-01 · **Blocked by:** —
**References:** [`../config/settings-registry.md`](../config/settings-registry.md) · [BP §1, §5, §8.4, §8.5] · CI-038, CI-161, CI-162
**Goal:** every campaign value the Velskins site shows comes from one validated file, with the defaults the sources give and empty values where the founder has not decided.
**Scope in:** `config/campaign.json` with every setting in the registry and its default; a Zod schema; a loader in a new `src/server/settings/` module that validates at boot and fails fast; typed accessors; bigint minor units for money and integer basis points for rates; empty optional values allowed.
**Scope out:** using the settings in features (each feature ticket); the comparison data file (E4-11); removing Valstara's own configuration files (their E2 tickets).
**Files:** `config/campaign.json` (new), `src/server/settings/schema.ts`, `src/server/settings/load.ts`, `src/server/settings/index.ts` (new), `src/server/settings/AGENTS.md` (new), `src/server/config.ts` (boot validation call).
**Build:** As the registry says. Money is parsed from strings of digits into `bigint`; rates into integer basis points; dates as RFC 3339 UTC; image paths limited to `public/images/items/`.
**Security:** the file holds no secret; a secret in it fails validation (a test feeds one).
**Acceptance criteria:**
- Every key in the registry exists in `config/campaign.json` with the registry's default, and the schema rejects unknown keys.
- Invalid values fail boot with a message naming the key.
- Money values are `bigint`; no money is a JS `number` anywhere in the module.
**Tests:** `test/settings.test.ts` (new: defaults, rejects, bigint parsing, empty optional values).
**Founder decisions (2026-12-17):**
1. **E1-05 adds only the boot validation call to `src/server/config.ts`; the two e-mail sending subdomains and the giveaway start date there stay exactly as they are.** The call loads and validates `config/campaign.json` through `src/server/settings/` when `config.ts` is evaluated, so a bad file stops boot. Leave `productionResendSendingDomain = 'send.valstara.com'`, `productionBrevoSendingDomain = 'mail.valstara.com'` and their validation unchanged: E1-01 item 2 left them for E7-01, which sources them from `email.transactionalDomain` and `email.broadcastDomain` (PL-OQ-14). Leave `giveawayPublishedStart = new Date('2026-10-01T00:00:00.000Z')` and its two uses unchanged, and list it in the PR's follow-ups for the tech lead to give an owner. This is a narrow exception to `AGENTS.md` §2 rule 5 for those existing lines only: E1-05 adds no Valstara name, domain or date anywhere *(accepted under the standing rule for questions the documents settle)*.
2. **E1-05 edits the `Dockerfile` so the runtime image carries the settings module and its file; the price input stays for E2-01.** In the build stage, add a separate line `COPY config/campaign.json ./config/campaign.json` and do not change the existing `config/` COPY line, which still names `config/valstara-prices.json` (E2-01 removes it). In the runtime stage, add `COPY --chown=node:node --from=build /app/src/server/settings ./src/server/settings` and `COPY --chown=node:node --from=build /app/config/campaign.json ./config/campaign.json`. The Valstara ticket citations in the `Dockerfile` comments stay for E10-05. `test/production-image-entry-closure.test.mjs` must pass with no assertion changed, because it follows the new import from `src/server/config.ts`. Because that test does not see a JSON file read at run time, `test/settings.test.ts` gains a test that the runtime stage copies both `src/server/settings` and `config/campaign.json` and fails when either line is removed. `Dockerfile` joins the ticket's Files *(accepted under the standing rule for questions the documents settle)*.
3. **`campaign.competition.prizes[].places` is an inclusive range `{ from, to }`.** `from` and `to` are positive integers with `from ≤ to`, so a single place has `from = to` and the grouped prize is `{ "from": 4, "to": 10 }`. The schema rejects unknown keys in the range, entries out of ascending order and ranges that overlap. The default stays the empty list. This matches design spec §4.9, which shows one row per group ("4th–10th: {prize}"). The registry row in `docs/config/settings-registry.md` is updated to define `places` this way *(accepted under the standing rule for questions the documents settle)*.
4. **The settings loader refuses any string value anywhere in `config/campaign.json` that is shaped like a credential, under a defined contract.** Refused: (a) any match for the four patterns in `scanSecrets` in `scripts/ci/security-gates.mjs` (PEM private key header, `ghp_`/`github_pat_`, `AKIA`, `sk_live_`/`sk_test_`); (b) the key prefixes of this project's providers, `re_` followed by 16 or more letters, digits or `_` (Resend), and `xkeysib-` or `xsmtpsib-` (Brevo); (c) a JSON Web Token, three base64url segments separated by dots with the first starting `eyJ`; (d) any run of 32 or more consecutive ASCII letters and digits (the registry's "token-shaped value"); (e) any URL carrying user information (`scheme://user@` or `scheme://user:password@`). The failure names the key and the rule. No error message, log line or thrown error quotes the rejected value or any other raw input. `test/settings.test.ts` feeds one value of each kind (a)–(e) and expects boot to fail. It also checks that every registry default and a filled, realistic configuration (labels, `https://` URLs, image paths under `public/images/items/`, RFC 3339 dates, digit-string money) still pass. The registry's security note in `docs/config/settings-registry.md` is updated to state this contract *(accepted under the standing rule for questions the documents settle)*.
5. **E1-05 changes no flag.** Each change under CI-162 stays with the ticket whose **Flag:** line names it (E2-01, E2-02, E2-03, E2-05, E2-06, E2-07, E4-11). In the same PR, E1-05 removes itself from CI-162's ticket column in `docs/change-inventory.md` and changes nothing else in that row *(accepted under the standing rule for questions the documents settle)*.
6. **E1-05 adds `config/campaign.json` to the two build input lists that omit it, and changes nothing else in either file.** Since item 1, `src/server/config.ts` validates `config/campaign.json` when it is evaluated, and Astro's `/404` prerender evaluates it, so `npm run build` reads that file. In `scripts/ci/app-build.mjs` add `'config/campaign.json'` to `inputPaths`, whose contract is "everything `npm run build` reads from the repository": `inputDigest` then rebuilds the cached `dist/` when the file changes, and `test/waitlist-age-rendered.test.mjs` and `test/helpers/trust-ledger-fixture-site.mjs`, which copy `inputPaths`, receive it. In `test/giveaway-rules-build.test.mjs` add `'config/campaign.json'` to the copy list in `buildFixture`. Because `inputPaths` now carries the file, remove the lines E1-05 added to `test/helpers/trust-ledger-fixture-site.mjs`, leaving that file as it is on `main`. Add no comment citing a ticket ID. Leave every existing Valstara name in both files as it is: this is a narrow exception to `AGENTS.md` §2 rule 5 for those existing lines only, as in item 1, and E1-05 adds no Valstara name anywhere. List each leftover in the two files with its owner in the PR's follow-ups: `config/valstara-prices.json` (E2-01, CI-118); the Valstara ticket citations in comments (E10-05); the rules assertions naming `support@valstara.com` and `valstara.com/giveaway/rules` (E4-07, CI-114); the build stamp name `.valstara-build-stamp.json` and the temporary directory prefix `valstara-rules-` (no owner yet, for the tech lead). `scripts/ci/app-build.mjs` and `test/giveaway-rules-build.test.mjs` join the ticket's Files *(accepted under the standing rule for questions the documents settle)*.
**Named test rewrite (founder-authorised 2026-12-17):** `test/giveaway-rules-build.test.mjs`, the `buildFixture` helper behind "a prize over the per-prize limit fails the Astro build" and the file's other fixture builds: the copied input list gains `config/campaign.json`, because the build now evaluates the boot settings check (item 1); every assertion and every other line stays.
**Docs:** [`../config/settings-registry.md`](../config/settings-registry.md) (mark implemented), [`../architecture/modules.md`](../architecture/modules.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E1-06 — The Taste Skill tooling for Velskins
**Model:** Opus 5.5 — Low · **Priority:** High · **Flag:** — · **Area:** tooling
**Milestone:** 1 Baseline and tooling · **Lane:** D · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E1-01 · **Blocked by:** —
**References:** founder decision 2026-12-15 · [`../engineering/taste-skill.md`](../engineering/taste-skill.md) · CI-153
**Goal:** every agent on a UI ticket can install, verify and load the Taste Skill (`design-taste-frontend`) at the pinned commit, under Velskins names.
**Scope in:** keep `scripts/dev/taste-skill.mjs`, its `taste-skill` npm script, `test/taste-skill.test.mjs`, `test/helpers/taste-skill-entry.mjs` and the `.taste-skill/` ignore entry; rename the cache folder `~/.cache/valstara` → `~/.cache/velskins`, the temporary fixture prefix `valstara-taste-` → `velskins-taste-`, and any other Valstara name in them; keep the pin (`952435f63acece7d2fcb4b4d3c1786c1c43603e0`, the current head of the skill's `main`) and its `SKILL.md` hash; make the error messages point at `docs/engineering/taste-skill.md`.
**Scope out:** using the skill (each UI ticket); moving the pin (founder decision); installing into the orchestrator's Codex homes (founder setup).
**Files:** `scripts/dev/taste-skill.mjs`, `package.json`, `test/taste-skill.test.mjs`, `test/helpers/taste-skill-entry.mjs`, `.gitignore`.
**Build:** rename only; behaviour unchanged.
**Security:** the installer verifies the pinned commit and the `SKILL.md` hash before linking; nothing is fetched at build or run time of the site.
**Acceptance criteria:**
- `grep -ri valstara scripts/dev/taste-skill.mjs test/taste-skill.test.mjs test/helpers/taste-skill-entry.mjs` returns nothing.
- `npm run taste-skill -- install` then `npm run taste-skill -- check` pass on a machine with Git, Node 22 and Playwright Chromium (command output in the PR).
- A wrong commit or a changed `SKILL.md` still fails `check` (existing tests).
**Tests:** `test/taste-skill.test.mjs` (renamed values only).
**Docs:** [`../engineering/taste-skill.md`](../engineering/taste-skill.md) (mark the installer done).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E2 — Remove what Velskins does not use

**Goal:** every Valstara feature that Velskins does not use is gone — routes, components, server code, database objects (by a new forward-only migration), flags, configuration, copy, assets, scripts and tests — with no dead code left. *8 tickets; two are blocked.*

**Exit criteria:** the change inventory's REMOVE rows are gone; the suite is green; no removed route answers.

**Founder decisions (2026-12-17), for every E2 removal (E2-01, E2-02, E2-03, E2-04, E2-06, E2-08):**
1. **Each E2 removal also removes its own feature from the language layer, in the same change.** Some of what an E2 ticket removes from the English copy, content, routes or sitemaps has a counterpart in the language layer. The ticket removes that counterpart too: the translated files in `src/copy/languages/<language>/` and `src/content/languages/<language>/` (the whole file when the English file goes, otherwise the same keys or passages), their entries in `src/copy/languages/<language>.ts`, its paths in `src/server/languages/routes.ts`, its imports and entries in `src/server/languages/sitemaps.ts`, and its imports and checks in `scripts/ci/language-check.ts`. It also removes the files and rows for them in the legacy fixtures marked `// removed by E2-07` (`test/fixtures/legacy/reviewed-translations/`, `test/fixtures/legacy/translation-source-headers/`). A test that reads those fixtures or lists loses only the removed feature's files, rows and routes, and no other assertion changes (CI-210). Nothing else in the language layer changes: which languages exist, the menu, `hreflang`, the language field, `config/languages.json`, `site.languages` and the remaining fixtures stay with E2-07. The files the ticket touches for this join its Files. Under every answer to PL-OQ-04, a removed feature's Valstara translations go, so this decides nothing about which languages the site keeps *(decided by the tech lead: settled by the change inventory's REMOVE class ("copy, tests, config … go, with no dead code left"), CI-210, `AGENTS.md` §3 rule 20 and E2-08 item 1)*.
2. **E2-01 takes the flags out of the header language menu.** CI-117 and CI-206 remove `market-flag.astro` and `public/images/flags/` under every answer to PL-OQ-04, and `market-flag.astro` reads `src/server/prices/marks.ts`, which E2-01 deletes. So in `src/layouts/BaseLayout.astro`, E2-01 removes the `MarketFlag` import, both uses, the `site-language-option__flag` wrapper, the `.market-flag` styles and the comments that describe the flag. In `src/server/languages/config.ts` it removes `languageFlags` and the `flag` field built from it. The menu keeps each language's name and code, and everything else about the menu stays with E2-07. Both files join E2-01's Files, and E2-01 does not wait for E2-07 *(decided by the tech lead: settled by CI-117, CI-206 and item 1)*.

### E2-01 — Remove the price index, price pages and provider showcase
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `prices.pages`, `prices.valstara_comparison`, `landing.offers` (removed) · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** L · **Review:** standard
**Depends on:** E1-02 · **Blocked by:** —
**References:** CI-115 – CI-120, CI-206, CI-210
**Goal:** the price-index tool and everything that shows its data are gone.
**Scope in:** `packages/price-index/`, `data/price-index/`, `reports/` (price index), `scripts/ci/price-index-*.mjs`, `scripts/ci/provider-showcase-check.ts`, the `price-index` npm scripts and the `check` step that validates it; pages `src/pages/prices/**`, `src/pages/price-index/**`; layouts `price-hub.astro`, `price-index-page.astro`, `prices-paused.astro`; components `price-tabs.astro`, `provider-banner.*`, `provider-rail.astro`, `service-mark.astro`, `market-flag.astro`, `src/components/landing/hero-price-cards.astro`, `products-section.astro`; `src/server/prices/`; copy `src/copy/prices.ts`, `provider-showcase.ts`; config `config/catalogue.json`, `config/markets.json`, `config/price-index.json`, `config/valstara-prices.json`; `public/images/providers/`, `public/images/flags/`; price sitemaps; the three flags; their tests and `test/fixtures/legacy/` entries marked `E2-01`.
**Scope out:** the comparison feature (E4-11), which is new and shares no code with the price index.
**Files:** as listed.
**Build:** delete; remove references from the landing page, sitemap, SEO, flags registry, CI and `package.json` workspaces.
**Security:** —
**Acceptance criteria:**
- None of the listed paths exists; `/prices`, `/price-index` and their children return 404.
- The flag registry no longer lists the three flags, and a stored value for them is ignored and reported once at boot.
- `npm run check` and the suite pass.
**Tests:** `test/removed-routes.test.mjs` (new, shared by E2: each removed route returns 404) · deleted tests listed in the PR.
**Founder decisions (2026-12-17):**
1. **E2-01 keeps the Cloudflare edge check in step with the routes and images it deletes.** `infra/cloudflare/assert-edge.mjs` still checks one route of each price page kind, picked from the sitemaps by `pricePageKinds` (its step 4). After E2-01 the sitemaps list none, so that step would fail at go-live. E2-01 deletes that step and `pricePageKinds`. In `test/e12-05-cloudflare.test.mjs` it deletes the test "one route of each price page kind is picked from the sitemaps, English first", which belongs to the removed feature (CI-210). Two other checks in `assert-edge.mjs` only borrow a price path or a provider image, so they stay and keep their assertions. The two redirect checks, which probe `/prices?x=1`, probe a path the site keeps, with the same query. The public-file check, which finds a provider image on the landing page, probes a file under `public/` that E2-01 does not delete. Every other check and test in both files stays unchanged. Both files join the ticket's Files, and E2-01 reports the result of `test/e12-05-cloudflare.test.mjs` in the PR. That way E10-02 and E10-06 can rely on the edge check *(decided by the tech lead: settled by this entry's Build ("remove references from … CI") and CI-206, CI-210)*.
2. **E2-01 renames the build stamp and the rules-test temporary prefixes, and nothing else, in the files around the price inputs it removes.** In `scripts/ci/app-build.mjs`, `stampName` becomes `.velskins-build-stamp.json`. In `test/giveaway-rules-build.test.mjs`, the `mkdtemp` prefix `valstara-rules-` becomes `velskins-rules-`. In `test/giveaway-rules-history.test.mjs`, `valstara-rules-history-` becomes `velskins-rules-history-`. Only these names change and every assertion stays. E1-05 left these three names without an owner (E1-05 item 6), and E10-05's scan would send them back to one. `test/giveaway-rules-history.test.mjs` joins the ticket's Files *(decided by the tech lead: settled by `AGENTS.md` §2 rule 5, E1-05 item 6 and E10-05's Scope out)*.
3. **E2-01 deletes every flag rendering from the language menu and shows the language code wherever the button showed only a flag.** `src/layouts/BaseLayout.astro` imports `market-flag.astro` and renders it in the language button and in each menu option; E2-01 deletes both renderings, the import, the `flag` field of `languageLinks` and `currentLanguage`, every `.market-flag` and `.site-language-option__flag` rule, and `languageFlags` in `src/server/languages/config.ts`. Today the button shows the flag alone between 64rem and 80rem and below 22.5rem; there it now shows the existing `{currentLanguage.code}`, so the code is visible below 80rem at every width (the `min-width: 64rem` rule that hides `.site-language-toggle__code` moves to `min-width: 80rem`, and the `width < 22.5rem` rule stops hiding the code; the chevron there stays hidden). The language names, codes, `hreflang` links, accessible name, menu label, popover and the off-by-default `site.languages` flag stay as they are. No icon is moved, kept or added, and no language is added or removed; which languages Velskins publishes stays with E2-07 and PL-OQ-04 *(accepted under the standing rule for questions the documents settle: this entry's Scope in (`market-flag.astro`, `public/images/flags/`), CI-117, CI-206 and plan §4 rule 5)*.
4. **E2-01 deletes the translation records and translations of every English source it deletes, and keeps those of shared files in step by deletion only.** Where E2-01 deletes an English source (`src/copy/prices.ts`, `src/copy/provider-showcase.ts`, `src/content/provider-showcase.*`, `src/content/price-index-methodology.md`, `config/markets.json`), it deletes, for each installed language, its header record under `test/fixtures/legacy/translation-source-headers/<language>/`, the translated module or document under `src/copy/languages/<language>/` or `src/content/languages/<language>/`, and its import and entry in `src/copy/languages/<language>.ts`. With `config/markets.json` go the market-name check in `checkLanguageCompleteness`, the `marketsFileSchema` import and the `config\/markets\.json` alternative in the header pattern of `scripts/ci/language-check.ts`. Where E2-01 edits a shared English source (landing, layout, SEO and the like), it deletes the same keys or sections from every installed translation, changes no surviving English or translated string, and then records the new English blob in each affected header record. `checkTranslationSources`, `checkLanguageCompleteness` and the test "the source check rejects stale English blobs for installed, unlisted copy" stay, with every assertion; no translation is written or rewritten. E2-07 keeps the English source headers for everything else *(accepted under the standing rule for questions the documents settle: this entry's Build ("remove references from … CI"), E1-02 item 10 and `AGENTS.md` §7)*.
5. **Plan §4 rule 5 binds what E2-01 writes and the leftovers E2-01 owns; other tickets' Valstara lines in files it touches stay, and are listed.** E2-01 removes every Valstara name it owns: everything under Scope in, `config/valstara-prices.json` and every reference to it, `prices.valstara_comparison`, the `:global(valstara-signup-form)` selectors in the price pages it deletes (E10-05 item 1), and the three names in item 2. It adds no Valstara name anywhere. It leaves every other Valstara line and assertion in a file it touches exactly as it is, among them the rules assertions naming `support@valstara.com` and `valstara.com/giveaway/rules` in `test/giveaway-rules-build.test.mjs` (E4-07, CI-114), and lists each such leftover with its owner in the PR's follow-ups, or "no owner yet, for the tech lead" where none is set. No exception is added to any scan or test. This is the reading E1-03 item 3 and E1-05 item 6 already apply *(accepted under the standing rule for questions the documents settle: E1-03 item 3, E1-05 item 6, E10-05 items 1–2 and `AGENTS.md` §3 rule 20)*.
6. **The three retired flags are reported once, by the boot command, and the report never stops the site from starting.** Delete `prices.pages`, `prices.valstara_comparison` and `landing.offers` from `src/server/flags/registry.ts` and from the defaults in `src/server/flags/service.ts`; the flag service reads only registered keys, so a stored value for them is ignored. In the run-as-main branch of `src/server/config.ts` (the `node ./src/server/config.ts` step the `Dockerfile` CMD runs before the web server), after `getConfig()` succeeds, call one function in `src/server/flags/` that lists only the three retired keys through the existing `CampaignFlagRepository.list` (no new SQL) and, if any is stored, writes one line naming the keys only, never their values, actor or time. If the flag store cannot be reached or the read fails, it writes nothing more than a one-line notice with no error detail, closes its connection, and the step's exit status and the start order stay exactly as today. Stored rows are not deleted. `test/flags.test.ts` gains tests, with an injected repository and output, that a stored retired key is reported once by name only, that no stored key reports nothing, that a failing store neither throws nor changes the exit status, and that a stored `prices.pages` row changes no registered flag; it joins the Tests line *(accepted under the standing rule for questions the documents settle: this entry's second acceptance criterion, the `Dockerfile` CMD, `AGENTS.md` §3 rules 13 and 14)*.
7. **The boot report finds the retired flags by asking the flag store for every stored key the registry no longer lists, so no retired key name is written in code or tests.** This replaces item 6's "lists only the three retired keys through the existing `CampaignFlagRepository.list` (no new SQL)", because a literal `prices.valstara_comparison` would break item 5 and E10-05's scan. `CampaignFlagRepository` in `src/server/db/campaign-flags.ts` gains one read, `listUnregistered(registeredKeys, limit)`: `SELECT key FROM campaign_flag WHERE NOT (key = ANY($1::text[])) ORDER BY key`, through `database.list` with the limit, returning key names only (no `enabled`, actor or time). The boot function in `src/server/flags/` passes every key of `campaignFlagRegistry` and a fixed cap of 100; if any key comes back it writes one line naming those keys only, and when exactly 100 come back the line says the list is cut short. Everything else in item 6 stands: it runs once, in the run-as-main branch of `src/server/config.ts` after `getConfig()`; a failing store gives a one-line notice with no error detail; the connection is closed; the exit status and start order are unchanged; no row is deleted. The four tests item 6 names use `prices.pages`, `landing.offers` and a made-up unregistered key, and none writes `prices.valstara_comparison`. `test/flags.test.ts` also gains one test on its real PostgreSQL database that the read returns only unregistered keys, in key order, within the limit, and no value. The same read reports any flag a later E2 removal retires, with no change. No scan, allowlist or test exception is added *(accepted under the standing rule for questions the documents settle: item 5, E10-05, `AGENTS.md` §3 rules 11 and 13)*.
8. **Until E5-02 rebuilds the hero, the landing page keeps its existing flag-off headings word for word, and the provider lead goes with the provider showcase.** In `src/pages/index.astro` the hero H1 always renders `landingCopy.hero.headingWithoutOffers` ("Subscriptions and AI tools for less") and the closing section always renders `landingCopy.final.headingWithoutOffers`, both unchanged in English and every translation. `offersOn` and every branch taken only while `landing.offers` is on are deleted, and `RewardsSection` receives `discount={null}` (`rewards-section.astro` is unchanged). The lead paragraph (`landing-hero__body`, `heroLeadLine`) is deleted, and so is the `landing-hero__frame` wrapper that only held the deleted cards, with their styles. The surviving entrance indices stay as they are (H1 0, note 2, form 3). `checkHeroLead`, `parseLandingHero`, `src/content/landing-hero.json` and `src/content/landing-hero.ts` are deleted, because they check the hero against `provider-showcase.json`, which E2-01 deletes; their translation records and `test/landing-hero.test.ts` go with them, under item 4. In `src/copy/landing.ts` and every translation, the keys only deleted code reads (`hero.heading`, `hero.lead`, `hero.leadProviders`, `hero.cards`, `final.heading`) are deleted, with the comments naming `landing.offers`. A key that a kept component still reads stays, even if it no longer renders. No string is written or reworded. The closing heading's Valstara name is listed as a leftover under item 5 *(accepted under the standing rule for questions the documents settle: this entry's Scope in and Build, item 4, item 5 and `AGENTS.md` §2 rule 4)*.
9. **The port checklist loses only the rows and targets of the content E2-01 deletes, as E2-08 item 1 already provides.** In `test/e11-07-port-checklist.test.ts`, `src/content/provider-showcase.ts` leaves the expected content-file list beside `provider-showcase.json`, and `src/content/landing-final.json` and `src/content/landing-final.ts` leave it with the comment above them (item 10). In the legacy fixture `test/fixtures/legacy/storefront-content-checklist.txt` (marked `// removed by E2-08`), the `src/content/price-index-methodology.md` row is deleted, and `/price-index` leaves the expected target set with the comment above it. Every other entry, row, target and assertion stays, and the checklist test itself stays until E2-08 deletes it *(accepted under the standing rule for questions the documents settle: E2-08 item 1, item 4, CI-210)*.
10. **E2-01 deletes the site shell's showcase-only parts and the closing-banner files that only the showcase fed, and keeps every other part of the shell.** In `src/layouts/BaseLayout.astro` it deletes the `provider-showcase` imports and `pageCopy` call, `productGroups` and its logo glob, the desktop Products link with its fallback button and `site-products-menu` popover, the mobile Products link and its group list, the footer's Products column, the `site-footer__trademark` paragraph, and their styles (every `site-menu--products` and `site-products-menu__*` rule, the `--site-products-menu-space` rules, and `.site-footer__trademark` from its shared selector list), with the comments that describe them. In `src/copy/layout.ts` and every translation (item 4) it deletes `productsMenuLabel`, the `#products` entry of `headerLinks`, the `products` entry of `footerGroups`, and the `/prices` footer link with its comment. The Trust Ledger link keeps its place: while `bundledTrustLedger().published`, it is inserted before the `/partners` link instead of before `/prices`, so the Company column reads Guarantee, About, Is Valstara legit?, Trust Ledger, Partners as today. `src/content/landing-final.json`, `src/content/landing-final.ts`, their translation header records, `test/landing-final.test.ts` and its `scripts/ci/shard-timings.json` entry are deleted; no page renders them. No string is written or reworded: `footerNavLabel` ("Products and company") stays and is listed in the PR as a leftover for E5-01. The assertions in `test/e11-04-claims-audit.test.mjs` and `test/landing-closing-rendered.test.mjs` that no final banner renders stay. `src/layouts/BaseLayout.astro` and `src/copy/layout.ts` are already in the Files; the shell redesign stays with E5-01 *(accepted under the standing rule for questions the documents settle: this entry's Scope in (`provider-showcase.ts`, `public/images/providers/`) and Build ("remove references"), item 4, item 8 and `AGENTS.md` §2 rule 5)*.
11. **The landing tests assert what the page renders after item 8, instead of the offers-on behaviour.** Where a landing test expects `hero.heading(...)` or `final.heading(...)`, it expects `hero.headingWithoutOffers` or `final.headingWithoutOffers`; a word-count or length check keeps its existing limit and applies it to that heading. Where a rewards test expects the supporting line built from the discount, it expects the line `rewards-section.astro` renders with `discount={null}` for the same variant. In `test/landing-themes.test.mjs`, "the ref-less landing response varies only by flag generation while ref bypasses", the ref-less response now takes the default flag state (item 12), so it expects `public, max-age=0, s-maxage=10`, as `test/landing-rendered-page.test.mjs` does, and the comment drops the `prices.pages` fallback; the `Vary` and generation-header assertions and the `?ref=` response's `private, no-store` stay. Every other assertion stays. If a surviving heading fails an existing limit, stop *(accepted under the standing rule for questions the documents settle: item 8, item 12 and `docs/testing/strategy.md` ("a test that would still pass if the feature broke is a defect"))*.
12. **With the three flags gone, a failed flag lookup returns every code default, and the flag tests count the fifteen that remain.** In `src/server/flags/service.ts` the lookup-failure branch returns `campaignFlagRegistry` unchanged, because its only exceptions were `prices.pages` and `landing.offers`. `docs/features/code-registry.md` loses the three rows, which carry the two lookup-failure exceptions. In `test/flags.test.ts` the count becomes 15 and the test name says fifteen; the lookup-failure test expects every code-declared default, its name drops the exceptions, its comment about them goes, and its `site.languages` assertions stay. The registry-to-document equality, the boolean check and item 6–7's new tests stay *(accepted under the standing rule for questions the documents settle: this entry's second acceptance criterion, items 6–7 and the `prices.pages` and `landing.offers` rows of `docs/features/code-registry.md`)*.
13. **A shared test, helper, fixture or CI file loses only its price-index, price-page and provider-showcase cases, and a check that only borrows a deleted path moves to a kept one.** Where a shared suite (the waitlist-age suites, accessibility, motion, inventory, SEO, social-card, language, landing performance, CI coverage, security fixtures and the like) has a case, fixture input or measurement that exists only for something E2-01 deletes, that case, input or measurement is deleted. A test file that tests only removed features is deleted with its `scripts/ci/shard-timings.json` entry. A build fixture that copies a deleted path stops copying it. A generic check that uses a deleted path only as its sample keeps every assertion and takes a kept path instead; in `infra/cloudflare/assert-edge.mjs` the public-file check probes `/favicon.svg` (item 1). Nothing generic is loosened: no threshold, allowlist, pattern, count limit or gate changes, and the stale-blob rejection test stays. Every deleted case and moved sample is listed in the PR. Any other test change still stops for a decision *(accepted under the standing rule for questions the documents settle: this entry's Scope in ("their tests") and Build, CI-210, item 1 and `AGENTS.md` §7)*.
14. **The partner-code test stops reading the showcase and keeps its explicit brand checks.** In `test/partner-code.test.ts`, "every provider in the showcase is on the brand blocklist" loses the `provider-showcase.json` read, its non-empty assertion and the per-provider loop. It is renamed to say the named brands are on the brand blocklist, and it keeps the `VALSTARA`, `NETFLIX`, `SPOTIFY` and `CHATGPT` assertions. `config/partner-code-blocklist.json` keeps every term; its `about` text loses only the sentence naming `src/content/provider-showcase.json`. The comment in `src/server/referral/partner-code.ts` that mentions the showcase stays. `VALSTARA` stays as an item-5 leftover, listed with its owner *(accepted under the standing rule for questions the documents settle: item 4, item 5 and CI-210)*.
15. **The closing heading's eight-word pin goes with the offers-on heading it pinned, and the seven-word heading limit stays.** In `test/landing-design.test.ts`, "landing marketing copy stays inside its heading, line, card and FAQ budgets", the line `assert.equal(words(landingCopy.final.heading(landingHero.discount)), 8);` and its comment ("The founder's closing heading (2026-12-04), one word over.") are deleted: they recorded an exception for `final.heading`, which item 8 deletes, and an equality on a deleted string is not a limit item 11 carries over. The `landingCopy.hero.heading(landingHero.discount)` entry leaves the headings list, because `landingCopy.hero.headingWithoutOffers` is already in it (item 11's substitution, without a duplicate). `landingCopy.final.headingWithoutOffers` ("Join the Valstara waitlist", four words) stays in the list under the existing seven-word maximum. The maximum, the line, card and FAQ budgets and every other assertion stay, and no copy changes (item 8) *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
16. **The compact-header keyboard test keeps an exact Chromium tab count, five stops shorter, and scrolls to the seller section instead of the deleted products section.** In `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero", both `page.locator('#products').scrollIntoViewIfNeeded()` calls take `#seller`, the first section below the hero once `products-section.astro` is gone (item 13). The Chromium tab count becomes 6: today's 11 stops are the Products link, the four product-group links, the four section links, the theme control and Join, and item 10 deletes the first five. Chromium still presses Tab exactly that many times without stopping early, so the test still fails if the compact menu gains or loses a stop. Firefox keeps its bound of 14 and its stop-on-focus. Every other assertion stays: Join's visible focus, the open menu, activation, the `#join` URL, the settled scroll, the visible email focus, the field's position and the menu's dismissal. If Chromium's sixth Tab does not land on Join, stop *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
17. **The footer's Company column keeps its place in the right-hand track after the Products column goes.** In `src/layouts/BaseLayout.astro`, one rule places `.site-footer__column` in the last track of the existing two-track `.site-footer__nav` grid (`grid-column: -2 / -1`) at every width. The grid, its tracks, gap and spans and every other footer style stay. Company's width and right edge stay exactly as today, as item 10 ("keeps every other part of the shell") requires, and moving it stays with E5-01 *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
18. **The JavaScript-off mobile-menu test keeps an exact tab count, six stops shorter, and keeps every assertion that is not about the Products rows.** In `test/layout-rendered-page.test.mjs`, "the mobile Products rows link to all four destinations with JavaScript off", the Products-only assertions go under item 13: the `linkInventory(menu.getByRole('list'))` equality with `landingProducts` and the closing `assertProductDestinations` call. The loop after the menu reopens presses Tab exactly 6 times with no early exit, down from 12: with JavaScript off the theme control is disabled, so today's stops are the Products link, the four product-group links, the four section links, Join and the hero lead's guarantee link, and items 8 and 10 delete the Products link, the four group links and the guarantee link, leaving the four section links and Join before the signup email. The test still fails if the menu or the hero gains or loses a stop. The test is renamed "the mobile menu keeps keyboard access to its links and the signup field with JavaScript off", and the comment above the loop says the Tabs pass the section links and Join to the signup email. The hidden start, the image-free menu, the 44px targets and visible focus on every menu link, the Escape dismissal with focus back on the trigger, the menu still open and the visible, focused signup email at 320, 390 and 768 pixels all stay. If the sixth Tab does not land on the signup email at any of the three widths, stop *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
19. **The seller layout test expects the hero directly above the seller section.** In `test/motion-system.test.mjs`, the assertion `assert.equal(box.previous, 'products', label)` expects `'join'`: once `products-section.astro` is gone, `#seller` is the first section below the hero (item 16), so the section-order check takes the kept section as its reference (item 13). Every other assertion in the test stays *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
20. **The reduced-motion hero test counts three entering elements.** In `test/landing-hero-rendered.test.mjs`, "with reduced motion the hero renders at rest, with no entrance, in the same boxes", `assert.equal(state.length, 4, where)` expects 3: the count is the hero's entrance inventory, and the lead's entry leaves it under item 8 and this file's named rewrite (H1 0, note 2, form 3 remain). The per-element at-rest assertions, the zero-animations check and the geometry comparison of the remaining keys stay; no new assertion is added *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
21. **The landing DOM-order test keeps its seller-to-guarantee check on the shortened anchor list.** In `test/landing-rendered-page.test.mjs`, "sections and header targets follow the landing brief in DOM order", `'products'` leaves the anchor list and `'#products'` leaves the header-target list (items 10 and 13), and `body.slice(positions[2], positions[3])` becomes `body.slice(positions[1], positions[2])`, which still spans `#seller` to `#guarantee`. The regex, the order assertion and every other assertion stay *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
22. **The social-card cache test keeps its selective-regeneration check on two kept pages, with a changed title as the change, and loses only its price-line step.** In `test/social-cards.test.ts`, "a changed page renders its own card only, and the cache keeps one build", the two cards take the outputs of `/` and `/leaderboard` in place of `/prices/netflix/sweden` and `/prices/netflix` (item 13), each with a short fixed test title that names no brand, and neither carries `priceLine`, which E2-01 deletes with the price renderer. The change that must re-render exactly one card becomes a different title on the first card, with the second card unchanged. The exact counts (2 rendered, then 1 rendered and 1 reused), the changed first image, the unchanged second image, the eviction to 2 cached images, the sans-font step (2 rendered, 0 reused) and both template steps stay. The monospace-font step and its comment go: it tested the price line, the only text set in that font, and is a removed-feature case under item 13. No count, threshold or other assertion changes; if the title change does not re-render exactly the first card, stop *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
23. **The localized SEO tests keep their duplicate-metadata rejection, planted on the localized terms and privacy pages in place of the deleted monthly reports, and lose only the price-only limit cases.** In `test/seo.test.ts`, "served localized reports reject overlong and duplicate metadata" serves `/terms` and `/privacy` and their localized versions from the language fixture in place of the two monthly report pages (item 13), passes those paths and pages to `checkRenderedLanguagePages`, keeps its passing run, and keeps the case that gives both localized pages the same `<title>` and expects `SEO metadata is missing or duplicated` naming a localized kept path. Its three price-only cases go (`SEO price description exceeds 155 characters`, `SEO price description is shared by`, `SEO price title exceeds 60 characters`), and its name drops "reports" and "overlong". "the SEO build rejects long or duplicate metadata in the published language fixture" plants the duplicate through the fixture translation's legal page copy, giving the terms and privacy pages the same metadata in place of the deleted `prices.pricesCopy.monthly` description, and expects `SEO metadata is missing or duplicated` naming a kept path. Its price description length case goes, and its name drops "long". The opening passing build, the restore of the original translation and the closing passing build stay. The fixture stops copying the price data only as item 13 provides. No pattern, limit or gate in `scripts/ci/seo-build-check.ts` changes; if either duplicate is not rejected, stop *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
24. **The boot report names only stored keys shaped like a flag key, and counts the others without writing them.** Item 7's line names a stored unregistered key only if it has the form every registered key has: at least two dot-separated segments, each starting with a lowercase letter, holding only `a-z`, `0-9` and `_`, and at most 31 characters long, with the whole key at most 64 characters (`^[a-z][a-z0-9_]{0,30}(?:\.[a-z][a-z0-9_]{0,30})+$`). Any other stored key is never written, in whole or in part: the line adds how many such keys were found and not shown, and when every key returned is of that kind the line gives only that count. The cut-short wording at 100 keys stays. The check lives in the boot function in `src/server/flags/`; `listUnregistered` and its SQL are unchanged. `test/flags.test.ts` gains a test, with an injected repository and output, that stored keys shaped like an e-mail address, an IPv4 address, a key with an upper-case letter and a key with a 32-character segment are never written and are counted, while `prices.pages` returned beside them is named. This applies [`../security/threat-model.md#3-redaction`](../security/threat-model.md#3-redaction) and the logging rule in [`../engineering/standards.md`](../engineering/standards.md) to item 7's line *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
25. **The boot report has a five-second deadline, and its expiry is handled as the store failure item 6 already describes.** `createPool` in `src/server/db/pool.ts` gains an optional second argument that sets pg's `statement_timeout` and `query_timeout`; the boot function opens its own pool with both at 5,000 ms, the same bound as the pool's existing `DEFAULT_CONNECTION_TIMEOUT_MS`, and every other caller's pool is unchanged. The whole report (connect, read, close) also runs under one 5,000 ms deadline with an injected timer, so a stalled connection cannot hold the step either. When the read fails or the deadline passes, the report writes item 6's one-line notice with no error detail, ends its connection without waiting on the database, and returns; nothing is retried, the step's exit status stays 0 and the start order stays as item 6 says. `test/flags.test.ts` gains a test with a repository that never answers and an injected timer, that the notice is written once when the deadline passes and nothing throws, and a test on its real PostgreSQL database in which a second connection holds `LOCK TABLE campaign_flag IN ACCESS EXCLUSIVE MODE` in an open transaction, that a child process running the boot report exits by itself with status 0 within 10 seconds, having written the notice and no key. `src/server/db/pool.ts` joins the ticket's Files, and [`../architecture/modules.md`](../architecture/modules.md) records the option with the boot report *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
26. **The shell accessibility test keeps its desktop scan of the header and footer as they render, because the desktop has no menu left to open.** In `test/layout-rendered-page.test.mjs`, "the shell passes axe with its menus open in both themes", the branch that hovers `[interestfor]` and waits for `#site-products-menu` is deleted, so at 1440 px the scan runs on the header and footer with nothing opened. The 390 px scan with the mobile menu open, both themes, the scanned selectors, the rule tags and the empty-violation assertion stay. No fixture flag changes; the language menu stays off in this file, and its scan stays with E2-07 *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
27. **The short-viewport Join test keeps its below-the-fold setup with a shorter viewport, not a changed hero.** In `test/landing-closing-rendered.test.mjs`, "the header Join focuses the email after scrolling to #join on a short viewport", the `openLanding` height changes from 360 to 240; the width stays 390 and both motion settings stay. Item 8 shortened the hero by deleting the lead and the frame, so after Join the signup field's bottom sits at about 304 px and no longer falls below a 360 px fold; the test's own precondition ("the field is below the fold") is what makes its fragment-position check meaningful, so the viewport moves and the precondition stays. Every assertion stays: the `#join` hash, the field below the fold, the fragment position within `tolerance`, and focus on `signup-email` with smooth and instant motion. No hero, header or form style changes (item 8; E5-02 rebuilds the hero). If at 240 px the field is not below the fold, or focus moves the fragment position, stop *(accepted under the standing rule for questions the documents settle: item 8, item 13 and `AGENTS.md` §6 and §7)*.
28. **E2-01 deletes the Valstara seller section now, in place of E5-01, because the shorter hero brings its letter-by-letter heading onto the first screen, where its font swap shifts the page.** Once item 8 shortened the hero, the seller heading (built from one span per letter) is in view when the delayed self-hosted font swaps in, and "the delayed self-hosted fonts swap with zero rendered CLS and selective preload" in `test/landing-themes.test.mjs` measures a non-zero shift; the same test passes on `origin/main`. The section is a Valstara section that no Velskins section replaces, and E5-01's Scope in already removes it ("`seller-section.astro`, `seller-letters.ts`"); E2-01 moves that one removal earlier, and E5-01 finds both files gone. E2-01 deletes `src/components/landing/seller-section.astro` and `src/components/landing/seller-letters.ts`, and in `src/pages/index.astro` the `SellerSection` import and `<SellerSection />`, so `#guarantee` follows the hero. In `src/copy/landing.ts` and every translation it deletes `landingCopy.seller` and keeps every other key and string, under item 4's rule for shared sources (delete the same keys on both sides, reword nothing, re-record the blob). Tests that exist only for the seller section go under item 13: in `test/motion-system.test.mjs` the four page tests "seller fits the redesign grid and passes the ten-position moment guard at every design width", "seller shows the finished statement immediately below 48rem and animates in reading order at 48rem", "seller renders whole from entry under reduced motion and without view-timeline support" and "seller has one accessible statement and passes WCAG axe in both themes" are deleted, with `openSeller`, `sellerFrame` and `assertSellerAtRest` once no surviving test uses them; this supersedes item 19 and its named rewrite. In `test/landing-design.test.ts` "the fixed seed gives the seller letters bounded, staggered offsets in reading order" and the `sellerLetters` import are deleted. The rest follows the named rewrites below. Unchanged: the zero-CLS test and its exact `0` assertions, `src/styles/tokens.css` (including `--seller-stagger-range` and `--seller-travel-range`) and `test/tokens.test.mjs`, the generic moment guard in `test/helpers/redesign-motion.mjs` with its seller branch, and the synthetic-fixture tests of that guard in `test/motion-system.test.mjs` (`momentFixture({ seller: true, ... })`); list each as a leftover for E5-01 in the PR. No other font, fallback, token or style changes. If, after the deletion, the zero-CLS test or any other test fails for a reason other than a reference to the deleted section, stop and report *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
29. **The surviving landing tests that used the seller section re-anchor on the guarantee section, and the seller breakpoint test goes with the section.** "seller shows the finished statement immediately below 48rem and animates in reading order at 48rem" is deleted under item 28, so its 900 px viewport is not changed. In `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero", both scroll calls take `#guarantee` in place of `#seller` (item 16 otherwise stands: Chromium presses Tab exactly 6 times with no early stop, Firefox keeps 14 and its stop-on-focus, every other assertion stays; if Chromium's sixth Tab does not land on Join, stop). In `test/landing-rendered-page.test.mjs`, "sections and header targets follow the landing brief in DOM order", `'seller'` leaves the anchor list and the `assert.match(body.slice(positions[1], positions[2]), /^id="seller".../u)` assertion, which measures only the seller section, is deleted; this supersedes item 21's slice change. The presence check, the order assertion, the header-target loop and every other assertion stay. In `test/landing-design.test.ts`, "landing marketing copy stays inside its heading, line, card and FAQ budgets" drops `landingCopy.seller.heading` from the headings and `sellerLineKey` from the line inputs and the exceptions, keeping the seven-word heading limit, the twenty-word line limit and every other input; "only the named seller and Promise III supporting lines exceed the line budget" is renamed "only the named Promise III supporting line exceeds the line budget", expects the exceptions to be exactly `['landingCopy.trust.promises[2].line']`, loses the seller string and its 28-word assertions, and keeps the Promise III string, its 35-word assertion and the closing comparison of `landingLinesOverBudget([])` with the exceptions. No limit rises, and no exception is added *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
30. **The Guarantee band renders at rest, without its scroll reveal, so the accessibility scan reads it as visitors see it once the seller section is gone.** With item 28's deletion, `#guarantee` follows the hero and its first card is in view on the first screen partway through its scroll reveal, so the site-wide axe scan in light mode reads the heading, supporting text and three status lines at reduced opacity and fails on contrast. In `src/components/landing/guarantee-section.astro`, E2-01 removes `data-reveal` from the `guarantee__heading` H2 and `data-reveal` and the `--reveal-index` style from each `guarantee__card`, and rewrites the component comment to say the heading and cards render at rest. Nothing else in the band changes: markup, copy, classes, the midnight background, `guarantee-promise.astro` and `guarantee-text.astro` stay. `src/styles/motion.css`, `src/styles/tokens.css`, every colour, font and style, and `test/helpers/redesigned-routes.mjs` (`scrollRevealCount` still counts reveals outside `#guarantee`) do not change; the now-unused `[data-reveal]` rules and that helper's comment are listed in the PR as leftovers for E5-01. The axe test, its routes, themes, rule tags and empty-violation assertion stay exactly as they are, and so does the Guarantee contrast test. If the scan still reports a violation on the Guarantee with the band at rest, or any other test fails for a reason other than the removed reveal, stop and report: no colour, token or gate changes *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
**Named test rewrite (founder-authorised 2026-12-17):** `test/layout.test.mjs`, "below 64rem the language button sits in the bar with its code, and the menu panel lists no languages": the pattern `@media \(min-width: 64rem\) \{\s*\.site-language-toggle__code \{\s*display: none;` becomes the same pattern with `80rem`, and the comment says the button shows the code wherever it showed only a flag (item 3). The test name, the mobile-panel assertions, the `site-language-toggle__code` markup assertion and the `.site-language-menu` assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/interface-primitives.test.mjs`, "all primitives and the icon registry are zero-JavaScript Astro components": `market-flag.astro`, `price-tabs.astro`, `provider-banner.astro`, `provider-rail.astro` and `service-mark.astro` leave the expected list, and the comment drops the price pages' service mark, market flag and plan tabs and the provider banner. Every other entry and assertion stays.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-hero-rendered.test.mjs`: in each test, the assertions and expected entries that name the lead (`.landing-hero__body`), the hero cards or the hero frame are deleted, including their entries in the expected entrance order, and a test name that lists them drops those words (item 8). Every assertion about the H1, the note, the form, the widths, the themes and the entrance indices of what remains stays, and no new spacing value is asserted.
**Named test rewrite (founder-authorised 2026-12-17):** `test/e11-07-port-checklist.test.ts`: `src/content/landing-hero.json`, `src/content/landing-hero.ts` and `src/content/provider-showcase.json` leave the expected content-file list, with the comment above the first two (item 8, Scope in). Every other entry and assertion stays. Any other test that fails only because it names the lead, the hero cards, `landing-hero.*` or `landing.offers` loses only those assertions, which the PR lists; any other change to a test stops for a decision.
**Named test rewrite (founder-authorised 2026-12-17):** `test/e11-07-port-checklist.test.ts`, "the checklist maps every portable Markdown source to one known storefront route and back": `src/content/provider-showcase.ts`, `src/content/landing-final.json` and `src/content/landing-final.ts` leave the expected content-file list, with the comment above the last two, and `/price-index` leaves the expected targets, with its comment; the fixture loses the `price-index-methodology.md` row (item 9). Every other entry and assertion stays.
**Named test rewrite (founder-authorised 2026-12-17):** the landing tests named in item 11 (`test/landing-rendered-page.test.mjs`, `test/landing-design.test.ts`, `test/landing-closing-rendered.test.mjs`, `test/landing-rewards-rendered.test.mjs`, `test/landing-themes.test.mjs`): the expected headings, the rewards supporting line and the ref-less cache header change to the behaviour item 11 states. Every other assertion stays, and the PR lists each change.
**Named test rewrite (founder-authorised 2026-12-17):** `test/flags.test.ts`: "the code registry declares exactly the eighteen documented keys and defaults" counts 15 and says fifteen; "a database lookup failure returns every code-declared default except prices.pages and landing.offers, which hide prices" expects every code default, drops the exceptions from its name and comment, and keeps its `site.languages` assertions (item 12). Every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-17):** `test/partner-code.test.ts`, "every provider in the showcase is on the brand blocklist": loses the showcase read, its non-empty assertion and the per-provider loop, is renamed for the named brands, and keeps the four named brand assertions (item 14).
**Named test rewrite (founder-authorised 2026-12-17):** shared tests, helpers and fixtures under item 13 lose only their removed-feature cases, inputs and measurements, and a check that only borrows a deleted path takes a kept one with every assertion unchanged. Each one is listed in the PR.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-design.test.ts`, "landing marketing copy stays inside its heading, line, card and FAQ budgets": the `final.heading` eight-word equality and its comment are deleted, and `hero.heading(landingHero.discount)` leaves the headings list (item 15). The seven-word maximum over every remaining heading, including `final.headingWithoutOffers`, and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero": `#products` becomes `#seller` in both scroll calls, and the Chromium tab count becomes 6 with no early stop; Firefox's 14 and its stop-on-focus stay (item 16). Every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-17):** `test/layout-rendered-page.test.mjs`, "the midnight footer follows the redesign grid at every width in both themes": the footer has one `.site-footer__column`, read as `companyColumn`, and the test asserts there is exactly one. The Products column's width, the 24px gap between the columns and the equal-top check are deleted. The checks that place the nav row against the brand (same top from 1024px, below the brand under it) take `companyColumn`. Company's width, its right edge at the container, the legal row below it, the footer box, brand and legal-row checks and `checkShellLayout` stay (item 17).
**Named test rewrite (founder-authorised 2026-12-17):** `test/layout-rendered-page.test.mjs`, "the mobile Products rows link to all four destinations with JavaScript off": renamed "the mobile menu keeps keyboard access to its links and the signup field with JavaScript off"; the `landingProducts` list-inventory assertion and the `assertProductDestinations` call are deleted, and the loop after the menu reopens presses Tab exactly 6 times instead of 12, with no early exit, its comment naming the section links and Join (item 18). The hidden start, the image-free menu, the per-link target size and focus, Escape with focus back on the trigger, the open menu and the visible signup email focus at all three widths stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/motion-system.test.mjs`, the seller layout test that reads `seller.previousElementSibling.id`: the expected predecessor changes from `'products'` to `'join'` (item 19). Every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-hero-rendered.test.mjs`, "with reduced motion the hero renders at rest, with no entrance, in the same boxes": the exact entrance count changes from 4 to 3 (item 20). Every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-rendered-page.test.mjs`, "sections and header targets follow the landing brief in DOM order": `'products'` and `'#products'` leave their lists and the seller slice reads `positions[1]` to `positions[2]` (item 21). The regex, the order assertion and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/social-cards.test.ts`, "a changed page renders its own card only, and the cache keeps one build": the two cards use the outputs of `/` and `/leaderboard` with brand-free test titles and no `priceLine`, the re-render trigger is a changed title on the first card, and the monospace-font step and its comment are deleted (item 22). The exact render and reuse counts, the image comparisons, the eviction count, the sans-font step and both template steps stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/seo.test.ts`, "served localized reports reject overlong and duplicate metadata" and "the SEO build rejects long or duplicate metadata in the published language fixture": both plant the duplicate metadata on the localized `/terms` and `/privacy` in place of the monthly reports and keep the `SEO metadata is missing or duplicated` rejection, now naming a kept path; the price description and title length cases and the shared price description case are deleted, and each name drops the words for the deleted cases (item 23). The passing runs, the restore of the original translation and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/layout-rendered-page.test.mjs`, "the shell passes axe with its menus open in both themes": the desktop setup that hovers `[interestfor]` and waits for `#site-products-menu` is deleted, and the test is renamed "the shell passes axe in both themes, with the mobile menu open at small width" (item 26). Both widths, both themes, the mobile-menu opening, the scanned selectors, the rule tags and the empty-violation assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-closing-rendered.test.mjs`, "the header Join focuses the email after scrolling to #join on a short viewport": the viewport height changes from 360 to 240 at width 390, because item 8's shorter hero brought the signup field above a 360 px fold (item 27). Every assertion and both motion settings stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/motion-system.test.mjs`: the four seller page tests named in item 28 are deleted with the seller section, with `openSeller`, `sellerFrame` and `assertSellerAtRest` once unused; this supersedes the named rewrite for item 19. The synthetic-fixture tests of the moment guard stay unchanged.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero": both scroll calls take `#guarantee` in place of `#seller` (item 29). The Chromium count of 6, Firefox's 14 and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-rendered-page.test.mjs`, "sections and header targets follow the landing brief in DOM order": `'seller'` leaves the anchor list and the seller-only `assert.match` on the slice is deleted, superseding item 21's slice change (item 29). The order assertion and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-design.test.ts`: the seller letters test and the `sellerLetters` import are deleted (item 28); the budget test drops the seller heading and the seller line and its exception; "only the named seller and Promise III supporting lines exceed the line budget" becomes "only the named Promise III supporting line exceeds the line budget" with the Promise III assertions kept (item 29). No limit changes.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-closing-rendered.test.mjs`, the Guarantee reveal checks (item 30): `readMotion` reads `blocks` from `#guarantee :is(.guarantee__heading, .guarantee__card)` in place of `#guarantee [data-reveal]`, so `assertAtRest` keeps its count of 4 and its copy count of 20. "only the Guarantee heading and cards reveal, and the FAQ and the close stay still" becomes "the Guarantee, the FAQ and the close carry no scroll reveal and stay still", and expects `band: []`; the FAQ, FAQ-animation and close expectations, the close count and both entering checks stay. "the Guarantee is solid midnight from its first pixel, and its heading and cards rise in order and never go back" becomes "the Guarantee is solid midnight from its first pixel, and its heading and cards are at rest at every scroll position": it reads the four blocks through the same selector and, at every width, theme and scroll point, keeps the midnight assertion and asserts each block is `still`, in place of the reading-order and never-fades-out checks. "each Guarantee block is at rest by 70%, …" keeps its name and loops over the same four blocks through that selector in place of `#guarantee [data-reveal]`; its FAQ, close and page-end assertions stay. No count, width, theme or tolerance changes, and every other test in the file stays.
**Docs:** [`../features/README.md`](../features/README.md), [`../architecture/modules.md`](../architecture/modules.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-02 — Remove the Trust Ledger and the trust pages
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `trust_ledger.page` (removed) · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E1-02 · **Blocked by:** —
**References:** CI-098, CI-110, CI-111, CI-210
**Goal:** Valstara's trust ledger and its "Triple Guarantee" pages are gone.
**Scope in:** `src/pages/trust-ledger.astro`, `src/pages/sitemaps/trust-ledger.xml.ts`, `src/pages/legit.astro`, `src/pages/guarantee.astro`, `src/pages/about.astro`, `src/layouts/trust-page.astro`, `src/components/landing/guarantee-*.astro`, `src/server/trust-ledger/`, `src/server/db/trust-ledger.ts`, `src/pages/api/admin/trust-ledger/`, `src/copy/trust-ledger.ts`, their content in `src/content/`, `config/trust-ledger-privacy-reviews.json`, `scripts/ci/trust-ledger-*`, the table(s) by a new migration, the flag, tests.
**Scope out:** the Velskins trust strip (E5-03).
**Files:** as listed; new migration `src/server/db/migrations/NNNN-drop-trust-ledger.sql`.
**Build:** delete; drop the tables and their grants in one forward-only migration.
**Security:** the append-only trigger goes with its table, nothing else changes permissions.
**Acceptance criteria:**
- The routes return 404; the tables do not exist after migrating.
- No code, copy or CI step references the trust ledger.
**Tests:** `test/removed-routes.test.mjs` (extended) · migration test for the drop.
**Founder decisions (2026-12-17):**
1. **E2-02 writes no migration: the checked-in schema has no Trust Ledger table, grant or trigger, so there is nothing to drop.** The baseline migrations in `src/server/db/migrations/` create no Trust Ledger object. The ledger's entries are files, its append-only rule is the CI scan `scripts/ci/trust-ledger-append-only.mjs`, and its figures are one read over shared tables (`src/server/db/trust-ledger.ts`). So the new migration on the Files line and the "migration test for the drop" on the Tests line fall away, and "the tables do not exist after migrating" holds with no migration and no new test. E2-02 deletes `src/server/db/trust-ledger.ts`; the `trust_ledger.waitlist_counted` action in `src/server/audit/actions.ts` (and its entry in `test/audit.test.ts`'s expected list, under item 5); `scripts/ci/trust-ledger-append-only.mjs`, its `.d.mts` and `scripts/ci/trust-ledger-check.ts`, with their uses in `scripts/ci/security-gates.mjs` and the `prebuild` and `trust-ledger` scripts in `package.json`. No migration, permission, grant or trigger changes, and the audit log's append-only permissions stay exactly as they are. In `docs/data/model.md` the "Trust-ledger tables" row says that the schema holds no Trust Ledger table and E2-02 drops nothing *(accepted under the standing rule for questions the documents settle: this entry's Security line ("nothing else changes permissions"), `AGENTS.md` §3 rule 10 and §5 (no scaffolding), and the checked-in migrations)*.
2. **The removed admin endpoint answers 404 to an authenticated admin and 401 without credentials, like every unknown `/api/admin/` path today, and the PR is labelled `human-review-required`.** `src/server/admin-auth/middleware.ts` authenticates the whole `/api/admin/` prefix before routing, and E2-02 does not change it. E2-02 deletes `src/pages/api/admin/trust-ledger/waitlist.ts`, its entry in `src/server/admin-auth/route-registry.ts` and `adminCopy.trustLedgerFigures` in `src/copy/admin.ts`. `test/removed-routes.test.mjs` asserts that `GET /api/admin/trust-ledger/waitlist` returns 404 with a valid admin credential from the test configuration and 401 without one. The change touches `src/pages/api/admin/` and `src/server/admin-auth/`, so the threat model's human-review list applies over this entry's **Review:** standard: the PR carries `human-review-required` and needs the founder's approving review *(accepted under the standing rule for questions the documents settle: `docs/security/threat-model.md` (paths that need human review), `AGENTS.md` §8 and this entry's Security line)*.
3. **`src/layouts/trust-page.astro` is deleted, and the three legal pages move to a new legal-only layout that renders exactly what the old one rendered for `kind: 'legal'`.** New `src/layouts/legal-page.astro` takes `title`, `description`, `summary` and `renderedHtml`, and renders `BaseLayout` with `themeToggle={false}` around `DocumentPage` with `kind="legal"`, the contents list from `contentsFromRenderedHtml(renderedHtml)` and the same `document__prose` article and slot. `src/pages/privacy.astro`, `src/pages/privacy/storage.astro` and `src/pages/terms.astro` import it in place of the old layout, drop the `kind` prop and change nothing else; their rendered markup stays the same. In `src/layouts/document-page.astro` the `'trust'` kind and its aside branch, the `/guarantee` promise strip (`onGuarantee` and the `GuaranteePromise` import), the Trust Ledger line in the partners card (`trustLedgerLine` and both of its paragraphs) and the `trustLedgerCopy`, `bundledTrustLedger` and `pageCopy` reads for it go; in `src/copy/document-pages.ts` the `trust` eyebrow and the `guarantee` card copy go, with their translated keys under the shared E2 language decision. The `legal`, `rules` and `partners` kinds render as before. E5-16 still owns what the legal pages say and whether they stay. Both new or changed layout files and `src/copy/document-pages.ts` join the Files *(accepted under the standing rule for questions the documents settle: this entry's Scope in, which names the layout, and `AGENTS.md` §3 rule 20)*.
4. **Shared surfaces lose every link to, and every line that depends on, what E2-02 deletes; nothing is reworded.** E2-02 removes: the `/legit` buttons in `src/pages/404.astro` and `src/pages/500.astro` with `errorPagesCopy.legit`; the `/legit` link and its `trust` label in the welcome e-mail (`src/server/email/transactional-templates.ts`, `src/copy/email.ts`); the `#guarantee` header link, the `/guarantee`, `/about` and `/legit` footer links and `trustLedgerFooterLink` in `src/copy/layout.ts`, with their use in `src/layouts/BaseLayout.astro`; the trust branches in `src/server/seo.ts` and `src/server/cache/render.ts` and the `trust` SEO copy; and in `src/server/email/weekly-note-content.ts` the `/trust-ledger` example in the comment, type note and error message becomes `/privacy`, with the message otherwise unchanged. In the landing FAQ it removes `landingCopy.trust` with the Guarantee band, the support card and photograph (CI-110: `landingCopy.faq.card`, `landingCopy.faq.photoAlt`, `src/content/support-photo.ts` and their markup and styles in `src/components/landing/faq-section.astro` and their reads in `src/pages/index.astro`), the two trust links (`landingCopy.faq.links`), and the `price`, `company` and `delivery` questions and answers with the code in `landingFaq()` that builds them. The FAQ heading, line, e-mail action, every other question and answer, the welcome e-mail's other content and the error pages' other actions stay word for word. Translated counterparts go under the shared E2 language decision. If `docs/brand/copy-rules.md` names the support card as where the response-time wording is used, E2-02 notes there that it is not shown until a later ticket places it, and changes nothing else in that file *(accepted under the standing rule for questions the documents settle: CI-110, this entry's second acceptance criterion and Build ("delete"), and `AGENTS.md` §2 rule 5)*.
5. **A surviving test, helper, fixture or CI file loses only its cases, assertions, inputs, rows and measurements for what E2-02 deletes, and a check that only borrows a deleted path takes a kept one.** A test file that tests only removed features (among them `test/trust-ledger.test.ts`, `test/trust-ledger-rendered.test.mjs`, `test/trust-ledger-browser.test.mjs` and `test/trust-pages.test.mjs`) is deleted with its `scripts/ci/shard-timings.json` entry and its fixtures (`test/fixtures/legacy/trust-pages-approved-copy.txt` and the Trust Ledger, guarantee, legit and about rows and files under `test/fixtures/legacy/`). In `test/fixtures/legacy/storefront-route-dispositions.txt` only the deleted routes' rows go; "every source page and API route has a recorded cutover disposition" stays until E2-08 deletes it. `test/flags.test.ts` updates only its expected count under the E1-02 named rewrite. Nothing generic is loosened: no threshold, allowlist, pattern, count limit, contrast minimum or gate changes. Every deleted case and moved sample is listed in the PR. Any other test change, or a surviving assertion that fails for a reason other than a removed item, stops for a decision *(accepted under the standing rule for questions the documents settle: this entry's Scope in ("tests"), E2-01 item 13, E2-08's decisions of 2026-12-16 and `AGENTS.md` §7)*.
6. **Plan §4 rule 5 binds what E2-02 writes and the leftovers E2-02 owns; other tickets' Valstara lines in files it touches stay, and are listed.** E2-02 removes every Valstara name in what it deletes or changes under items 1–5 and adds none. It leaves every other Valstara line in a file it touches exactly as it is (for example the remaining `Valstara` strings in `src/copy/layout.ts`, `src/copy/landing.ts`, `src/copy/email.ts` and their translations, and the admin realm in `src/server/admin-auth/middleware.ts`), and lists each with its owner in the PR's follow-ups, or "no owner yet, for the tech lead" where none is set. No exception is added to any scan or test *(accepted under the standing rule for questions the documents settle: E1-03 item 3, E1-05 item 6, E2-01 item 5 and `AGENTS.md` §3 rule 20)*.
7. **The landing page's search description loses only its Triple Guarantee clause, in English and in each of the six translations, by deletion; no word is added or reworded, and the SEO check stays as it is.** Item 4 removes the claim, but deleting `landingCopy.meta.description` whole would fail `validatePageMetadata` in `src/server/seo.ts`, which refuses an empty description, and item 5 keeps that check. So only the clause and the words that join it go, and each sentence ends at the word before them: in `src/copy/landing.ts` it becomes "Join the waitlist for Valstara, a direct seller of digital goods."; in `src/copy/languages/<language>/landing.ts` it ends "…einem Direktverkäufer digitaler Waren." (de), "…que vende bienes digitales directamente." (es), "…un vendeur direct de biens numériques." (fr), "…che vende beni digitali direttamente." (it), "…sklepu, który sam sprzedaje dobra cyfrowe." (pl) and "…som säljer digitala varor direkt." (sv), with every earlier word unchanged. The `landingCopy.meta.description` row in `test/fixtures/legacy/reviewed-translations/<language>/copy/landing.txt` loses the same words in both columns, so "every installed … copy key matches the reviewed translation" keeps every assertion, and the landing source-header records take the new English blob as under E2-01 item 4. The title and the remaining Valstara words stay for E9-02 (CI-122) and are listed under item 6. The same claim in `src/copy/partner-dashboard.ts` (`flyer.line`) and `src/content/partner-message-templates.json` is not E2-02's: it stays and is listed in the PR with its owner, or "no owner yet, for the tech lead" *(accepted under the standing rule for questions the documents settle: items 4 and 5, E2-01 item 4 ("by deletion only"), the Brand Brief's words to avoid and `AGENTS.md` §2 rule 7)*.
8. **Item 7's "the SEO check stays as it is" keeps `validatePageMetadata` and every rule of the SEO gate; it does not stop item 5 from removing what the gate and the SEO tests hold for the deleted routes.** Item 7 protects the empty-description refusal and the gate's limits, patterns, duplicate checks and rendered checks; none of them changes. Under item 5, `scripts/ci/seo-build-check.ts` loses the `/about`, `/guarantee`, `/legit` and `/trust-ledger` bindings, `trustPaths` and the reads of `about.md`, `guarantee.md`, `legit.md` and `trust-ledger-how-we-count.md`, the `trustLedgerEntryFile` import and the `src/content/trust-ledger/` branch, and the `trust_ledger.page` fixture flag. In `test/seo.test.ts`, "sitemap routes reconcile with page files and include only the current rules revision" loses the `trust-ledger.astro` exclusion and its two Trust Ledger assertions; the robots test's public-route loop loses `/legit`, `/guarantee` and `/about`; "the published llms.txt summarizes only existing public routes" loses those three paths, and `public/llms.txt` loses their three lines and the "About Valstara" heading they sit under, with its summary line unchanged and listed in the PR follow-ups under item 6. "the alternate graph rejects a one-way link, a missing target and a wrong lang" and "built language responses must have complete reciprocal alternates and the declared lang" take `/terms` (and `/<fixture language>/terms`) in place of `/about`, keeping every assertion. In `test/seo-rendered.test.mjs` the three paths leave the list and `/legit` leaves the server-rendered skip; the landing skip stays. The trust social kind and its fallback card go with item 4's trust branches. If a moved sample does not give the same result or rejection, stop and report *(accepted under the standing rule for questions the documents settle: items 5 and 7, the D-034 instruction "fails for a reason other than a removed item", and E2-01 items 13 and 23)*.
9. **Item 2's 401 expectation is withdrawn: the removed admin endpoint answers 404 with and without a credential, exactly like every unknown `/api/admin/` path on `main`, and a registered admin route proves authentication still holds.** Item 2's premise was wrong: the admin authentication runs in Astro's middleware, which runs only for a matched route, and `src/pages/404.astro` is prerendered, so the Node adapter serves it from disk with no middleware for every unmatched path (as its own comment says). Item 2's binding parts stand: `src/middleware.ts` and `src/server/admin-auth/middleware.ts` do not change, no route is added, and the PR is labelled `human-review-required`. In `test/removed-routes.test.mjs`, the trust test asserts that `GET /api/admin/trust-ledger/waitlist` returns 404 without a credential and 404 with `fixtureAdminHeaders(new Date())`, and that `GET /api/admin/health` on the same server returns 401 without a credential and 200 with a credential from `fixtureAdminHeaders`; its name becomes "the removed trust pages, sitemap and admin endpoint return 404, and a registered admin route still requires authentication". That 401 and 404 tell a caller without a credential which admin paths exist is unchanged from `main` and is listed in the PR as a follow-up for admin hardening (E8-01), not fixed here *(accepted under the standing rule for questions the documents settle: item 2 ("Do not change the admin middleware", "like every unknown `/api/admin/` path today"), `src/pages/404.astro` and `AGENTS.md` §5)*.
10. **The no-JavaScript mobile-menu keyboard test presses Tab exactly 5 times, not 6, because item 4 removes the `#guarantee` link from the menu.** In `test/layout-rendered-page.test.mjs`, "the mobile menu keeps keyboard access to its links and the signup field with JavaScript off", the walk from the reopened menu passes the three remaining section links (`#how`, `#rewards`, `#faq`) and Join to the signup email, one stop fewer than on `main`; the loop's bound becomes 5 and nothing else in the test changes. If the fifth Tab does not leave `#signup-email` focus-visible and topmost at 320, 390 or 768 px, stop *(accepted under the standing rule for questions the documents settle: items 4 and 5 and the `test/landing-themes.test.mjs` named rewrite on this entry)*.
11. **The sticky-bar occlusion test samples every 20 px, not 40 px, because items 4 and 5 shortened the landing page below the length its sample count assumed.** In `test/signup-sticky-bar-rendered.test.mjs`, "scrolled through every later section, no content paints over the bar", only the loop step changes from `y += 40` to `y += 20`; the loop still starts at `globalThis.scrollY` after `scrollPastHero`, so every position sampled before is still sampled. The `bar.hidden` skip, the eight probe points per position, the founder-report comment, `covered.checked > 100` and `assert.deepEqual(covered.found, [])` all stay. If the run checks 100 positions or fewer, or finds any element over the bar, stop *(accepted under the standing rule for questions the documents settle: item 5 and the E2-01 item 27 and E2-02 item 10 named rewrites)*.

**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero": both scroll calls take `#faq` in place of `#guarantee`, the first section below the hero that survives, and the Chromium tab count becomes 5, because item 4 removes the `#guarantee` header link; Chromium still presses Tab exactly that many times with no early stop. Firefox's 14 and its stop-on-focus, and every other assertion, stay. If Chromium's fifth Tab does not land on Join, stop.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-rendered-page.test.mjs`, "sections and header targets follow the landing brief in DOM order": `'guarantee'` leaves the anchor list and `#guarantee` leaves the header targets (item 4). The presence check, the order assertion, the header-target loop and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/landing-design.test.ts`: the budget test drops the `landingCopy.trust` inputs and `promiseThreeKey`, so its exception list is empty, and keeps the 7-word and 20-word limits; "only the named Promise III supporting line exceeds the line budget" becomes "no landing supporting line exceeds the line budget" and asserts `landingLinesOverBudget([])` equals `[]`, dropping the Promise III string and word-count assertions. The FAQ budget loses only the removed questions and answers. No limit changes.
**Named test rewrite (founder-authorised 2026-12-17):** `test/accessibility.test.mjs`: `/about`, `/guarantee`, `/legit` and `/trust-ledger` leave the route lists; the view-transition test's same-origin navigation goes between `/terms` and `/privacy` in place of `/legit` and `/guarantee`, with every assertion kept; "trust and legal pages fit mobile and desktop, and stay light for a dark system setting" becomes "legal pages fit mobile and desktop, and stay light for a dark system setting" and keeps its legal routes and assertions; "E11.5-12: text on midnight bands and the closing form clears AA contrast at rendered sizes in both themes" drops `#guarantee` from its scopes and keeps the footer, `#join-close`, both themes, both widths and the AA minimums (items 4 and 5).
**Named test rewrite (founder-authorised 2026-12-17):** `test/seo.test.ts`, "the /sitemap.xml index lists pages.xml and the Trust Ledger sitemap" becomes "the /sitemap.xml index lists pages.xml": the served index still equals `sitemapIndexXml()`, its locations are exactly `['https://valstara.com/sitemaps/pages.xml']` and `Object.values(childSitemaps)` is exactly `['/sitemaps/pages.xml']` (item 8).
**Named test rewrite (founder-authorised 2026-12-17):** `test/seo.test.ts`, "the build fixture rejects missing metadata, duplicate metadata and a new uncovered page": the rendered-description case writes `dist/client/terms/index.html` (title and canonical for `/terms`) in place of the `/about` file and still expects `rendered description is missing`; the `about.md` blank-description case, which no kept fixture page can carry, becomes a direct `validatePageMetadata(['/one'], [{ pathname: '/one', title: 'Title', description: '' }])` that throws `/missing or duplicated/`, beside the existing duplicate assertion. The opening passing build, the binding case, the new-page case and the duplicate assertion stay (item 8).
**Named test rewrite (founder-authorised 2026-12-17):** `test/seo.test.ts`, "a missing page PNG serves the typed fallback through both rendered card layouts": `/giveaway/rules` (the rules card, through the rules layout) replaces `/about`; `/terms` stays, the name stays and every assertion stays (item 8).
**Named test rewrite (founder-authorised 2026-12-17):** `test/layout-rendered-page.test.mjs`, "the mobile menu keeps keyboard access to its links and the signup field with JavaScript off": after the menu reopens, Tab is pressed exactly 5 times in place of 6, with no early stop, because item 4 removes the `#guarantee` menu link (item 10). The widths 320, 390 and 768, the per-link size and focus walk, the Escape and trigger-focus checks, the reopen, the `menu.waitFor()` and the signup-email focus-visible and topmost assertion with its message all stay.
**Named test rewrite (founder-authorised 2026-12-17):** `test/signup-sticky-bar-rendered.test.mjs`, "scrolled through every later section, no content paints over the bar": the scroll step becomes 20 px in place of 40 px, because the removals of items 4 and 5 shortened the page (item 11). The starting position, the hidden-bar skip, the probe points, the `checked > 100` minimum and the empty `found` assertion all stay.
**Docs:** [`../data/model.md`](../data/model.md), [`../features/README.md`](../features/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-03 — Remove early access, the reward ladder, coupons and discounts
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `email.referred_welcome_line` (removed) · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** L · **Review:** human
**Depends on:** E1-02, E2-08 *(decided by the tech lead: settled by item 1 below)* · **Blocked by:** —
**References:** [BP §1, §8.4, §8.5] · [ADR-007](../architecture/adr/007-removed-valstara-features.md) · CI-026 – CI-029, CI-035, CI-080, CI-174
**Goal:** the referral system counts referrals and nothing more: no tiers, milestones, coupons, discounts, early access or reward gating.
**Scope in:** `src/server/referral/{rewards.ts,reward-state.ts,ladder-presentation.ts,partner-perks.ts,partner-welcome-presentation.ts}` and their uses; access-window logic in `src/server/referral/config.ts`; `src/server/db/referral-coupon.ts`, `partner-milestone-mail.ts`; `src/copy/referral-ladder.ts`; the `milestone_reached` template; `src/components/landing/rewards-section.astro`; tables `milestone_award`, `referral_coupon`, `retained_partner_entitlement` (new migration); early-access and two-date copy; the flag; tests. **E2-03 owns the two-date launch lines in `src/copy/landing.ts`** (`landingCopy.faq.answers.launch` and `landingCopy.final.launch`) and the dates they read (`earlyAccessDate`, `couponLadder.publicLaunchDate` and `launchDates`): it removes the early-access date and every clause that names it, and the one launch date left reads `launch.month` from the settings registry, so it names July 2027. E4-10 does not change those lines *(decided by the tech lead: settled by this entry's Scope in and first acceptance criterion, ADR-003, CI-035, CI-036, CI-038 and the register order)*.
**Scope out:** referral codes and attribution (kept; changed in E4-04, E4-05); the leaderboard (E4-12).
**Files:** as listed; new migration.
**Build:** delete; the confirmed-referral count stays derived from edges.
**Security:** no attribution data is lost: `referral_edge` is untouched.
**Acceptance criteria:**
- No code, copy, e-mail or page mentions tiers, milestones, coupons, discounts, early access or access windows (a test scans the copy layer and templates for the Valstara terms).
- Referral counts on `/me` and in admin still compute from edges.
- The dropped tables do not exist after migrating.
**Tests:** `test/referral-attribution.test.ts` (kept, passes) · `test/removed-rewards.test.ts` (new: scan and table absence).
**Founder decisions (2026-12-18):**
1. **E2-03 runs after E2-08 and starts from the code E2-08 leaves.** Two Valstara exports read the tables E2-03 drops. The store hand-off export (`src/server/db/handoff.ts`, `src/server/subscriber/handoff.ts`) reads `milestone_award` and `referral_coupon` and calls `couponExpiresAt`. The Valstara attribution export (`src/server/db/attribution-export.ts`, `src/server/partner/attribution-export.ts`, `scripts/export-attribution.ts`, `test/attribution-export.test.ts`) reads `referral_coupon` and `retained_partner_entitlement` and imports `couponLadder`, `couponExpiresAt` and `accessWindows`. E2-08 removes both (E2-08 item 4), so E2-03 neither removes nor strips either export, and no reader of its dropped tables is left in them *(decided by the tech lead: settled by E2-08's Scope in, CI-103, CI-104 and `AGENTS.md` §3 rule 20)*.
2. **"Referral counts on `/me` and in admin still compute from edges" means the edges as E2-03 finds them.** E2-03 removes the reward parts and leaves unchanged which edges count. Counting only members who signed in with Steam and confirmed their e-mail is E4-05's work (its Goal and third acceptance criterion); E4-05 depends on E4-04, which depends on E2-03, so E2-03 does not wait for it *(decided by the tech lead: settled by this entry's Build and Scope out, and E4-05)*.
3. **E2-03's new migration drops the reward-only columns as well as the three tables, and keeps every attribution column, row and protection.** Besides `milestone_award`, `referral_coupon` and `retained_partner_entitlement`, the migration drops `referral_edge.reward_state` (migration `0001`), `referral_edge.welcome_discount_pct` with its `referral_edge_partner_discount_pair` check (migration `0067`), and the tier and access-window columns of `subscriber` (among them `referral_tier` and `access_window`). In the same migration it recreates `protect_partner_attribution()` so that `partner_id` and `attribution_method` stay write-once exactly as today, without the discount column, and drops the discount column from the `velskins_app` grants; every other constraint, index, grant, trigger and erasure check on `referral_edge` and `subscriber` stays, and every edge row stays. The Security line's "`referral_edge` is untouched" means no attribution data and no attribution protection changes; the dropped columns hold only reward data. A partner edge no longer carries a discount *(accepted under the standing rule for questions the documents settle: this entry's Goal, Build and Scope out, ADR-007, ADR-005, `AGENTS.md` §3 rules 3 and 19)*.
4. **Item 2 is proven against the real database after the new migration.** The existing tests that read the confirmed-referral count for `/me` and for admin run unchanged in what they assert, against a real database migrated through E2-03's migration; they lose only their reward-state inputs and assertions (item 3). E2-03 adds no Steam predicate and no synthetic-only proof; E4-02 and E4-05 add Steam identity and the verified-member count *(accepted under the standing rule for questions the documents settle: item 2, E4-05, `AGENTS.md` §6)*.
5. **The admin CSV loses `referral_tier` and `access_window`, and nothing else.** Both leave the header, the rows and the query (`src/server/subscriber/export-csv.ts`, `src/server/db/admin-export.ts`); every other column, its order and every filter stay. `test/admin-export.test.ts` and its legacy fixture lose only those two columns. E8-01 still owns every other admin CSV change (CI-096) *(accepted under the standing rule for questions the documents settle: this entry's first and third acceptance criteria and item 3)*.
6. **The landing giveaway card and leaderboard link move unchanged into a smaller `#rewards` section.** `src/components/landing/rewards-section.astro` is deleted. A new `src/components/landing/giveaway-section.astro` keeps `id="rewards"`, its heading, the flag-controlled giveaway card and the footer with the leaderboard link exactly as they render today, with the same flags, attributes and copy keys. Only the access row, the coupon row and the supporting paragraph's access and discount variants go. The rendered-page assertions for the giveaway card and the leaderboard link stay unchanged; only assertions on the removed rows go. E5-07 still builds the Velskins giveaway section and E4-12 the leaderboard *(accepted under the standing rule for questions the documents settle: this entry's Scope in and Scope out, E5-07, E4-12 and `AGENTS.md` §3 rule 20)*.
7. **The legal pages stay with E5-16; E2-03 does not change them.** `src/content/privacy.md`, `src/content/terms.md`, `src/content/privacy-storage.md`, their translations under `src/content/languages/` and `src/copy/legal.ts` stay exactly as they are, and each claim in them about a feature E2-03 removes is listed in the PR's follow-ups for E5-16. The scan test covers the copy layer (`src/copy/`) and the templates (the page, layout and component templates and the e-mail templates), as the first acceptance criterion says, with no exception or allowlist entry added for any file *(accepted under the standing rule for questions the documents settle: E2-02's statement that E5-16 owns what the legal pages say, E5-16 and this entry's first acceptance criterion)*.
8. **Partner copy loses only its early-access and discount clauses; the replacement partner terms stay with E4-06.** In the partner pages, the partner dashboard, the partner message templates and their translations (among them `src/copy/partners.ts`, `src/copy/partner-dashboard.ts`, `src/content/partner-programme.json`, `src/content/partner-message-templates.json` and their files under `src/copy/languages/` and `src/content/languages/`), E2-03 deletes the smallest clause that names early access, an access window, the two-date launch, a tier, a milestone, a coupon or a discount, or the whole sentence where the clause cannot go alone. It adds no word and changes no other word; where a line then makes no sense, it goes and is listed. The commission terms that remain, and their replacement, are E4-06's (blocked by PL-OQ-17) *(accepted under the standing rule for questions the documents settle: this entry's Scope in ("early-access and two-date copy") and first acceptance criterion, E4-06 and `AGENTS.md` §2 rule 4)*.
9. **Plan §4 rule 5 binds what E2-03 writes and the leftovers E2-03 owns; other tickets' Valstara lines in files it touches stay, and are listed.** E2-03 removes every Valstara term it owns under its Scope in and items 3–8 and adds none. It leaves every other Valstara line in a file it touches exactly as it is (among them the landing headings and the `valstara-signup-form` selectors), and lists each with its owner in the PR's follow-ups, or "no owner yet, for the tech lead" where none is set. No exception is added to any scan or test *(accepted under the standing rule for questions the documents settle: E2-01 item 5, E2-02 item 6, E1-03 item 3, E1-05 item 6 and `AGENTS.md` §3 rule 20)*.
10. **A surviving test, helper, fixture or CI file loses only its cases, assertions, inputs, rows and measurements for what E2-03 removes, and nothing generic is loosened.** E2-01 item 13 and E2-02 item 5 apply to E2-03. A test file that tests only removed features (among them `test/coupon-ladder.test.ts` and `test/referral-milestone.test.ts`) is deleted with its `scripts/ci/shard-timings.json` entry and its fixtures (among them `test/fixtures/legacy/referral-coupon-ladder.txt`). A surviving suite that writes a dropped table or column (item 3) or imports a deleted module only in its setup or fixtures while testing kept behaviour (among them the giveaway, erasure, attribution-health and partner suites) loses only that input or import; every assertion on kept behaviour, the real database and the real concurrency stay. A mixed suite (among them the landing, e-mail and claims-audit suites and the reviewed-translation fixtures under `test/fixtures/legacy/reviewed-translations/`) loses only the cases, assertions and lines for the removed rows, clauses, dates, templates and flag (items 6 and 8). The two-date launch-line tests (`test/launch-dates-copy.test.ts` and `test/landing-faq.test.ts`) lose only their early-access-date and two-date assertions; where they assert the launch date that remains, they expect what this entry's Scope in names: `launch.month` from the settings registry, so July 2027. The named test rewrites below are the only other changes. No threshold, allowlist, pattern, count limit or gate changes, and no exception is added to any scan. Every deleted case, removed input and changed title is listed in the PR. Any other test change, or a surviving assertion that fails for a reason other than a removed item, stops for a decision *(accepted under the standing rule for questions the documents settle: this entry's Scope in ("tests") and first acceptance criterion, E2-01 item 13, E2-02 item 5 and `AGENTS.md` §6 and §7)*.
11. **The new migration keeps the partner-edge endpoint rule, retires the verification-order guard with its column, and rebuilds the erasure guard from `0079`.** The migration takes the next free number after origin/main's last (`0080-…` today; renumber if main gains a migration first). In it: (a) before it drops `referral_edge_partner_discount_pair` and `welcome_discount_pct` (item 3), it adds `referral_edge_partner_endpoints CHECK (partner_id IS NULL OR (referrer_id IS NOT NULL AND referred_id IS NOT NULL))`, the endpoint half of the dropped check from migration `0067`, unchanged; (b) the access-window column `subscriber.verification_order_window` (migration `0061`) goes with its trigger `verification_order_window_write_once`, its function `preserve_verification_order_window()` and its `velskins_app` UPDATE grant; (c) it drops `subscriber_erased_fields` and re-adds it exactly as migration `0079` has it, without the `access_window IS NULL` and `referral_tier=0` clauses, and recreates `erase_subscriber_identity(uuid)` with `CREATE OR REPLACE` exactly as `0079` has it, without `access_window=NULL` and `referral_tier=0`, keeping `SECURITY DEFINER`, its `search_path`, the pending-request guard and its grants. Every other clause, constraint, index, grant and trigger stays (item 3). `test/removed-rewards.test.ts` asserts, against the real database after migrating, that the three tables, the dropped columns, the trigger and the function are absent, and that a partner edge with a null referrer or referred is still rejected; the existing erasure tests prove the rebuilt guard *(accepted under the standing rule for questions the documents settle: item 3, this entry's third acceptance criterion, ADR-005 and `AGENTS.md` §3 rules 3 and 19)*.
12. **The partner invite and first-signup e-mails stay; only their "milestone" names and their removed-feature clauses go.** `src/server/db/partner-milestone-mail.ts` is deleted as this entry's Scope in says, and its `InviteCandidate`, `FirstSignupCandidate` and queries move unchanged into a new `src/server/db/partner-notification-mail.ts`, as `createPartnerNotificationMailRepository`. `src/server/partner/milestone-mail.ts` becomes `src/server/partner/notification-mail.ts`: `partnerMilestoneMailBatchLimit` becomes `partnerNotificationMailBatchLimit`, and its comment and error message lose the word "milestone"; `createPartnerInviteJob` and `createPartnerFirstSignupJob` keep their names, behaviour, batch cap, recipients, schedule and templates (`partner_invite`, `partner_first_signup`). Their callers change only the import. Their copy loses only the clauses item 8 names. Only the `milestone_reached` template, its copy, its renderer, its producer and its analytics entry go. If a moved query reads a dropped column or table, stop and report *(accepted under the standing rule for questions the documents settle: this entry's Scope in and first acceptance criterion, item 8, CI-026 – CI-029 and `AGENTS.md` §5)*.
13. **The new migration gives every `milestone_reached` row in `email_send` a terminal state with the existing codes, and sends and deletes nothing.** In the same migration: a `milestone_reached` row in state `queued` with `submission_started_at IS NULL` becomes `state='failed'`, `last_error='legacy_unrecoverable'` (as migration `0034` did); a `milestone_reached` row in state `queued` with a submission marker becomes `state='failed'`, `last_error='provider_outcome_uncertain'`; both set `updated_at` to `CURRENT_TIMESTAMP`. Rows in any other state, the send history and the business keys stay untouched, and no row is deleted. No error code is added. `test/removed-rewards.test.ts` asserts, against the real database, that after migrating no `milestone_reached` row is left `queued` and that a row in another state is unchanged *(accepted under the standing rule for questions the documents settle: `AGENTS.md` §3 rules 4 and 12, migration `0034` and `docs/api/README.md#closed-code-set`)*.
14. **E2-03 removes the welcome discount, its 15 % floor and the flyer's discount line; E2-04 still removes the flyer, the kit and the ambassador machinery.** `src/server/referral/partner-perks.ts` is deleted as this entry's Scope in says. `partnerWelcomeDiscount` and every use of it go, among them the discount in `src/server/partner/dashboard-presentation.ts` and the perk line the flyer and kit presentation (`src/server/partner/kit-presentation.ts`) render; the flyer page, the QR code, the kit downloads and the `student_ambassador` type stay for E2-04. The two `partners.enabled` readers, `partnerAttributionEnabled` and `partnerAttributionEnabledForWrite`, move unchanged, with their comments, into a new `src/server/referral/partner-attribution-flag.ts`; `src/server/partner/short-link.ts`, `announcement.ts` and `digest.ts` change only the import. The register order stays: E2-03, then E2-04, whose "15 % floor" is then already gone *(accepted under the standing rule for questions the documents settle: this entry's Scope in and first acceptance criterion, E2-04's Scope in, the register order and `AGENTS.md` §3 rule 20)*.
15. **`test/db.test.ts` loses only its checks and inputs for the objects items 3 and 11 drop; every other assertion, the real database and the generated-row property stay.** This widens the `test/db.test.ts` named rewrite below, which otherwise stops on such a check. In the table-list case, `milestone_award`, `referral_coupon` and `retained_partner_entitlement` leave the expected list. In "the named database constraints exist in the PostgreSQL catalogue", `uq_milestone_award_subscriber_tier_kind` leaves the queried names and the expected rows. In "unique keys reject duplicates at the database level" and "all unique constraints and the write-once trigger hold across seeded generated rows", the `milestone_award` insert and its duplicate-rejection go with their ids (`awardId`, `duplicateAwardId`) and the `tier` generator, and the generated id array shrinks by those two ids (13 to 11); every `referral_edge` insert drops the `reward_state` column and its `'none'` value. Every other expected table and constraint, every other insert and rejection, and the property run stay unchanged. Proof that the dropped objects are gone is `test/removed-rewards.test.ts`'s (item 11); no suite pinned to migration `0079` is added *(accepted under the standing rule for questions the documents settle: items 3, 10 and 11, this entry's third acceptance criterion and `AGENTS.md` §6)*.
16. **The renamed partner notification mail suite drops only its verification-order-window setup step.** In `test/partner-notification-mail.test.ts` (the renamed `test/partner-milestone-mail.test.ts`), the `verify()` helper loses the `assignVerificationOrderWindow(id, 'wave-2')` call through `createReferralCouponRepository`, its assertion and that import, because item 11 drops the column and the repository goes with this entry's Scope in. `verify()` keeps every other step, and every assertion on verification, referral confirmation, dispatch, recipients and the batch cap stays, against the real database. No suite of the earlier schema is added *(accepted under the standing rule for questions the documents settle: items 10, 11 and 12 and this entry's Scope in)*.
17. **The kept landing helpers move out of `ladder-presentation.ts` into `src/server/referral/landing-presentation.ts`, and their callers and tests change only the import and the removed configuration argument.** `src/server/referral/ladder-presentation.ts` is deleted as this entry's Scope in says. `landingFaq` with `LandingFaqItem` and `LandingFaqState`, `landingHeroNote` and `landingLaunchLine` move into the new file; each takes an optional `pageLanguage` (`PageLanguage`) in place of the `LadderPresentationConfiguration` argument, and loses only the early-access, coupon and two-date parts items 8 and 10 remove; the launch date reads `launch.month` (July 2027). `src/pages/index.astro` and `src/components/landing/faq-section.astro` change only the import and the argument they pass. In the tests that call these helpers (among them `test/landing-faq-rendered.test.mjs`, `test/landing-faq.test.ts` and `test/launch-dates-copy.test.ts`), the import path changes to the new file and a configuration argument becomes the page language or goes; every assertion on the surviving FAQ items, the hero note and the launch line stays, the rendered test still compares the rendered FAQ with `landingFaq()`, and only the assertions item 10 removes go. If a surviving assertion fails for any other reason, stop and report *(accepted under the standing rule for questions the documents settle: this entry's Scope in and first acceptance criterion, items 8 and 10 and `AGENTS.md` §6)*.
18. **The disqualified-partner case asserts the partner's ineligibility through `findLivePartner()`, the query that gates new partner attribution.** In `test/partner-attribution.test.ts`, "a disqualified partner’s verified friend keeps earned perks through recomputation and erasure", `assert.equal((await perks.findPerks(partner.subscriberId))?.active_partner, false)` becomes `assert.equal(await perks.findLivePartner(partner.subscriberId, null), null)`, against the real database: the same eligible-partner and active-code predicate, now read where attribution reads it. `findPerks()` goes with `partner-perks.ts` (item 14). The `assertFriendPerks()` helper and both its calls go, because each of its assertions reads a welcome discount or an access window this entry removes, and `welcome_discount_pct` leaves the erasure read and its expected row. The rejected linked edge, the confirmed count of 0 and the erasure assertions on `referrer_id`, `referred_id` and `partner_id` stay unchanged. The case is retitled "a disqualified partner loses its confirmed referrals and its eligibility, and erasure clears the linked edge", and the `earlyAccess` import goes *(accepted under the standing rule for questions the documents settle: items 10 and 14, ADR-005 and `AGENTS.md` §6)*.
19. **The landing FAQ keeps its flag matrix, with five questions while the giveaway is open and four while it is closed.** With the early-access and coupon questions gone (items 10 and 17), `landingFaq()` returns, in order, the launch, giveaway (only while `giveaway.open` is on and its rules revision and box policy are given), cost, e-mail and leave questions. No surviving question then depends on `referral.enabled`, so `referralEnabled` leaves `LandingFaqState`, the call in `src/pages/index.astro` and `src/components/landing/faq-section.astro`, and every `landingFaq()` call in the tests; the giveaway, rules and box-policy guards stay. In `test/landing-faq-rendered.test.mjs` the five combinations stay, each still setting `referral.enabled`, `giveaway.open` and `waitlist.age_13` on the page, and their counts become 5, 4, 5, 4 and 5; the helper count, the rendered `<details>` count, the exact order, the collapsed state and the comparison with `landingFaq()` stay. In `test/landing-faq.test.ts` the expected list loses the two questions (`seven` becomes `five`), each state's filter loses `coupons`, the case is retitled "the questions follow their flags: five, four, five and four, in the Build order, with no hole", and its last check expects 5. In `test/landing-design.test.ts` the comment "All seven questions, with every flag on." becomes "All five questions, with the giveaway open." and `faq.length` expects 5; the 7-word and 45-word limits stay. In `test/landing-closing-rendered.test.mjs` `frameCopy.faqQuestions` loses the two questions, and the comment above `renderedFaq` says "(four)" for "(six)". Every other assertion stays *(accepted under the standing rule for questions the documents settle: this entry's first acceptance criterion and items 10 and 17)*.
20. **The joining section shows two cards, "Enter your email address" and "Confirm your email", whatever the referral flag, and keeps its grid.** The third card carried only removed features: with referrals on, the early-access share line and the referral meter from `landingReferralProgress()` (deleted with `ladder-presentation.ts`, item 17); with referrals off, "We email you when early access opens." and "Early access is open". No document supplies other copy for it, so E2-03 writes none. `src/components/landing/steps-section.astro` takes `referralEnabled` (boolean) in place of `referralProgress`, renders the join and confirm cards in both states, and keeps the heading with `how.headingLine` while referrals are on and `how.headingLineWithoutReferrals` while they are off; the share, meter and early-access branches go, and no style rule changes, so the desktop grid keeps three columns with two filled. `src/pages/index.astro` passes `{referralEnabled}` and drops the `referralProgress` computation and its import, beyond item 17. `how.steps[2]`, `how.shareLine`, `how.inboxHeading`, `how.inboxLine`, `how.illustration.progress` and `how.illustration.earlyAccessSubject` leave `src/copy/landing.ts` and every translation (item 21). In `test/landing-catalogue-rendered.test.mjs`, "Steps uses the redesign grid at every ticket width in both themes" expects `cards.length` 2, with every geometry assertion unchanged. "Steps renders the configured threshold and uses the inbox with referrals off" becomes "Steps renders the join and confirm cards with referrals on and off": with referrals on, the heading assertion stays and the `h3` and `p` lists lose their third entry, and the meter and progress-label assertions go; with referrals off, the `<li` count expects 2, the confirm-line match, the `<meter\b|friends confirmed|Share your link` refusal and the pause refusal stay, and the three matches for the removed inbox copy go; the isolated rebuild with a changed `waveOneReferralThreshold` goes, as it tests only the removed configuration. In `test/landing-design.test.ts` `shareLineKey`, its `landingCards()` entry and `landingCardsOverBudget([shareLineKey])` go, `landingCardsOverBudget([])` expects `[]`, and the comment loses "with the founder's third step as the only exception (2026-12-04)". Every other assertion stays *(accepted under the standing rule for questions the documents settle: this entry's first acceptance criterion, items 10 and 17, `AGENTS.md` §2 rule 4 and design spec §8)*.
21. **E2-01 item 4 applies to E2-03's translations: deletion only, then the new English blob in each affected header record.** Where E2-03 deletes an English source under `src/copy/` or `src/content/` (among them `src/copy/referral-ladder.ts`), it deletes, for each installed language, its header record under `test/fixtures/legacy/translation-source-headers/<language>/`, the translated module or document and its import and entry in `src/copy/languages/<language>.ts`. Where it edits a shared English source (items 6, 8, 10, 19 and 20), it deletes the same keys, clauses or sentences from every installed translation, changes no surviving English or translated string, and then records the new English blob in each affected header record. The legal sources item 7 leaves alone keep their records. `checkTranslationSources`, `checkLanguageCompleteness` and the test "the source check rejects stale English blobs for installed, unlisted copy" stay with every assertion; no translation is written or rewritten. E2-07 keeps the English source headers for everything else *(accepted under the standing rule for questions the documents settle: E2-01 item 4, the Epic E2 language decision, items 8 and 10 and `scripts/ci/language-check.ts`)*.
22. **`partnerMilestoneMailBatchLimit` is renamed everywhere it is read, with no alias.** Item 12's "Their callers change only the import" means no behaviour changes: `src/server/subscriber/maintenance.ts` imports `partnerNotificationMailBatchLimit` from `src/server/partner/notification-mail.ts` and reads it at both job calls in place of the old name. The cap (100), the job names, their order and their schedule stay. No local alias keeps the old name. The renamed suite (`test/partner-notification-mail.test.ts`) imports and reads the new name under its existing named rewrite *(accepted under the standing rule for questions the documents settle: item 12 and `AGENTS.md` §5)*.
23. **The "How it works" motion case counts the two cards' eleven elements.** With item 20's two cards, the motion inventory read by `readMotion()` holds the heading and five elements in each card: 11 in place of 16. In `test/landing-catalogue-rendered.test.mjs`, "nothing in "How it works" moves, and the three cards stay at rest as the page scrolls" becomes "nothing in "How it works" moves, and the two cards stay at rest as the page scrolls", and `assert.equal(steps.length, 16)` becomes `assert.equal(steps.length, 11)`. The six widths, the six scroll fractions, the at-rest, transform, visibility, box and animation-name checks, the `[data-reveal]` count of 0, the `getAnimations({ subtree: true })` count of 0 and the `loopIssues()` check stay unchanged. If the count is not 11, stop and report *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
24. **The FAQ launch answer and the closing line name the launch month with only the word before it changed; this wording is the registered stand-in P-002.** *(Stand-in P-002, founder decision 2026-12-18: what stands there for now is the wording below; the founder later confirms or supplies the English and six translated versions of the two "when do we open" lines (the FAQ launch answer and the closing line), now that they name only the launch month (July 2027). PL-OQ-04 (which languages the site keeps) stays open.)* In `src/copy/landing.ts` and each installed translation under `src/copy/languages/<language>/landing.ts` (de, es, fr, it, pl, sv), the FAQ launch answer loses its early-access sentence (item 17) and, in it and in the closing line (`final.launch`), only the preposition before the month changes, from the day-date form to the month form: English `on` → `in`; German `am` → `im`; Spanish `el` → `en`; French `le` → `en`; Swedish `den` → `i`; Italian `${onDate(…)}` → `a ${month}` (`onDate` stays for its other uses); Polish gains `w ` before the month in the locative, taken from a twelve-name table of the Polish month names that throws on an unknown name. Every other word of both sentences stays. So English reads "The public launch is in July 2027. Join the waitlist and we'll email you when the store opens." and "We open to everyone in July 2027. Join and we'll email you." No other translation string changes. The tests change only the two exact English expectations of the FAQ launch answer (`test/landing-faq.test.ts` and `test/launch-dates-copy.test.ts`), the two reviewed-translation rows (`landingCopy.faq.answers.launch` and `landingCopy.final.launch` in each `test/fixtures/legacy/reviewed-translations/<language>/copy/landing.txt`) and the header blobs item 21 records; `checkTranslationSources`, `checkLanguageCompleteness` and their tests stay unchanged. Each of the seven copy files carries a `FOUNDER-INPUT P-002` comment beside the two lines (never in text a visitor sees). `docs/open-questions.md` §6 gains the P-002 row: what the founder supplies (above), the seven copy files and the fixture rows as its location, PL-OQ-04 as its open question and E2-03 as its ticket. This exception to item 21's "changes no surviving English or translated string" covers these two lines only *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
25. **The partner direct-message template keeps `{link}` on its own line once its early-access and discount sentence goes.** In `src/content/partner-message-templates.json` and its six translations under `src/content/languages/<language>/`, the `direct-message` body's conditional sentence (English "If you join the waitlist through my link and confirm your email, you get early access and a welcome discount on your first order: ") names only removed features but holds the template's only `{link}`, which `parsePartnerMessageTemplates()` in `src/server/partner/kit.ts` requires exactly once. Item 8's whole-sentence deletion applies: the text from the space before that sentence up to `{link}` is replaced by one line break, so the first paragraph ends after its second sentence and `{link}` stands alone on the next line, followed by the unchanged code paragraph. No word is added, `{code}` and every other sentence stay, and the validator, the placeholder assertions and the other two templates (item 8) stay unchanged. The deletion is listed in the PR *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
26. **The `short-post` and `community-post` partner templates follow item 8; item 25's "stay unchanged" means only that item 25's line-break rule does not apply to them.** In `src/content/partner-message-templates.json` and its six translations under `src/content/languages/<language>/`, `short-post` loses only the clause before `: {link}` that promises early access and a welcome discount: English " to get early access and a welcome discount on your first order", German ", dann bekommst du Vorabzugang und einen Willkommensrabatt auf deine erste Bestellung", Spanish " para tener acceso anticipado y un descuento de bienvenida en tu primer pedido", French " pour obtenir l'accès anticipé et une réduction de bienvenue sur votre première commande", Italian ": avrai l'accesso anticipato e uno sconto di benvenuto sul primo ordine", Polish ", aby dostać wcześniejszy dostęp i rabat powitalny na pierwsze zamówienie", Swedish ", så får du tidig tillgång och en välkomstrabatt på din första beställning". So English reads "Join through my link and confirm your email: {link} (or enter code {code})." `community-post` loses, in each language, the whole sentence that promises early access and a welcome discount, with the space before it (English " People who join through my partner link and confirm their email get early access and a welcome discount on their first order."), because its subject cannot stand without that predicate; the first paragraph then ends after the waitlist sentence. No word is added. `{link}`, `{code}`, the commission disclosures, every other sentence and the `_comment` field stay; the validator (`parsePartnerMessageTemplates` in `src/server/partner/kit.ts`), the placeholder and copy-rule assertions in `test/partner-kit.test.ts` and `scripts/ci/partner-kit-check.ts` stay unchanged. Other tickets' Valstara lines in these templates stay (item 9). Item 21 records the new English blob in each header record. Both deletions, per language, are listed in the PR *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
27. **The rewards footer's disclosure assertion predicts its count from the referral flag, not from the removed referral row.** The footer renders while `referral.enabled` or `leaderboard.public` is on (item 6), and the removed `'referral'` row stood in for the referral flag in the test fixture. In `test/landing-rewards-rendered.test.mjs` each variant gains `referral: true` (A, B, D, F, H) or `referral: false` (C, E, G, I), matching its flags, and the disclosure check expects `Number(variant.leaderboard || variant.referral)` *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
**Named test rewrite (founder-authorised 2026-12-18):** `test/referral-attribution.test.ts`, "concurrent attribution writes exactly one database-backed edge and stamps its referrer once": its two direct `referral_edge` inserts drop the `reward_state` column and its `'none'` value, because item 3 drops the column; every assertion, the concurrency and the real database stay unchanged.
**Named test rewrite (founder-authorised 2026-12-18):** `test/db.test.ts`: E2-03's new migration (item 11) is appended to the three pinned migration lists (the `initialRun` and ledger lists of "migrations run once, record checksums, …" and the ledger list of "the migration runner is idempotent …"), and `appliedCount` becomes 80. Nothing else in the file changes; a check in it on an object item 3 or item 11 drops stops for a decision. It runs against the real database.
**Named test rewrite (founder-authorised 2026-12-18):** `test/partner-milestone-mail.test.ts` becomes `test/partner-notification-mail.test.ts`, with its `scripts/ci/shard-timings.json` entry renamed: its imports follow item 12, the word "milestone" leaves its titles and messages, and its assertions on clauses item 8 deletes go. Every other assertion, the real database and the batch-cap checks stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/db.test.ts`, the table-list case, "the named database constraints exist in the PostgreSQL catalogue", "unique keys reject duplicates at the database level" and "all unique constraints and the write-once trigger hold across seeded generated rows": they lose only what item 15 names (the three dropped table names, the `milestone_award` uniqueness constraint, the `milestone_award` inserts with their ids and `tier` generator, and `reward_state` with `'none'` in every `referral_edge` insert), because items 3 and 11 drop those objects; every other assertion, the real database and the property run stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-faq-rendered.test.mjs`, `test/landing-faq.test.ts` and `test/launch-dates-copy.test.ts`: they import `landingFaq`, `landingHeroNote` and `landingLaunchLine` from `src/server/referral/landing-presentation.ts` and pass a page language or no argument in place of a ladder configuration (item 17); every assertion on surviving output stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/partner-attribution.test.ts`, "a disqualified partner’s verified friend keeps earned perks through recomputation and erasure" becomes "a disqualified partner loses its confirmed referrals and its eligibility, and erasure clears the linked edge": its `findPerks().active_partner` assertion reads `findLivePartner(partner.subscriberId, null)` and expects `null`; `assertFriendPerks()` and the `welcome_discount_pct` erasure field go (item 18); every other assertion and the real database stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-faq-rendered.test.mjs`, `test/landing-faq.test.ts`, `test/landing-design.test.ts` and `test/landing-closing-rendered.test.mjs`: the FAQ counts become 5, 4, 5, 4 and 5 in the rendered matrix, the unit case is retitled "the questions follow their flags: five, four, five and four, in the Build order, with no hole" and expects 5, the copy-budget check expects 5, the closing suite's question list loses the early-access and coupon questions, and `referralEnabled` leaves every `landingFaq()` state (item 19); the flag matrix, exact order, collapsed state, word limits and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-catalogue-rendered.test.mjs`, "Steps uses the redesign grid at every ticket width in both themes" expects two cards, and "Steps renders the configured threshold and uses the inbox with referrals off" becomes "Steps renders the join and confirm cards with referrals on and off", losing only the third card's copy, meter and progress assertions and the changed-threshold rebuild; `test/landing-design.test.ts` loses the share-line card-budget exception and expects no card over budget (item 20). Every geometry, heading, confirm-line, refusal and token assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-catalogue-rendered.test.mjs`, "nothing in "How it works" moves, and the three cards stay at rest as the page scrolls" becomes "nothing in "How it works" moves, and the two cards stay at rest as the page scrolls" and expects `steps.length` 11 in place of 16 (item 23); every width, fraction, at-rest, visibility, box, reveal, animation and loop assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-faq.test.ts` and `test/launch-dates-copy.test.ts`: the exact English FAQ launch answer expects "The public launch is in July 2027. Join the waitlist and we'll email you when the store opens." (items 17 and 24, stand-in P-002), and the `landingCopy.faq.answers.launch` and `landingCopy.final.launch` rows of each `test/fixtures/legacy/reviewed-translations/<language>/copy/landing.txt` follow item 24's wording; every other assertion and row stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-rewards-rendered.test.mjs`, "all flag variants show their ordered rows, supporting line and leaderboard link": the count of "A referral counts once your friend confirms their email." expects `Number(variant.leaderboard || variant.referral)` in place of `Number(variant.leaderboard || variant.rows.includes('referral'))`, with the new `referral` field of item 27 on all nine variants; the exact-count check, every variant, the heading, giveaway-row and leaderboard-link assertions stay, and only item 6's removed-row assertions go.
**Docs:** [`../modules/referral.md`](../modules/referral.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-04 — Remove student ambassadors, the partner flyer and the partner kit
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** human
**Depends on:** E1-02, E2-03 *(decided by the tech lead: settled by E2-03's Scope in, which takes `src/server/referral/partner-perks.ts` and its uses, and by the register order. `partnerWelcomeDiscount` in that file holds the `student_ambassador` 15 % floor, and the flyer prints its result through `src/server/partner/kit-presentation.ts`. E2-03 deletes the function and its calls, so E2-04 starts from the code E2-03 leaves and does not edit `partner-perks.ts`)* · **Blocked by:** —
**References:** [BP §8.4, §8.5] · [ADR-006](../architecture/adr/006-partner-kinds.md) · CI-061, CI-066, CI-067
**Goal:** nothing about student ambassadors, campuses, flyers or the partner kit remains.
**Scope in:** the `student_ambassador` type, university and student-e-mail fields, the 15 % floor, ambassador copy; `src/pages/partners/dashboard/flyer.astro`, `src/server/partner/qr.ts`, `src/components/partner-kit-downloads.astro`, `src/server/partner/kit*.ts`, `src/content/partner-kit.json`, `scripts/ci/partner-kit-check.ts`; the columns by a new migration (existing rows of that type: none exist in a Velskins database; the migration converts any to `standard` and fails if a value is unexpected); tests.
**Scope out:** the Velskins partner kinds (E4-06).
**Files:** as listed; `src/server/partner/fields.ts`, `src/server/partner/config.ts`, `src/copy/partners.ts`, `src/copy/partner-dashboard.ts`; new migration.
**Build:** delete; the type enum keeps `standard` and `creator` until E4-06 replaces it.
**Security:** the columns with student e-mail addresses are dropped, not left empty.
**Acceptance criteria:**
- `grep -riE "ambassador|student|campus|university|flyer" src scripts config` returns nothing.
- `/partners/dashboard/flyer` returns 404.
**Tests:** `test/removed-routes.test.mjs` (extended) · partner tests updated.
**Docs:** [`../modules/partner.md`](../modules/partner.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-05 — Apply the age decision to the copied age mechanics
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `waitlist.age_13` · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E1-02 · **Blocked by:** PL-OQ-13
**References:** [`../open-questions.md`](../open-questions.md) PL-OQ-13 · CI-012
**Goal:** the age rules on the site are exactly the founder's answer to PL-OQ-13.
**Scope in:** per the answer: remove the 13+/16+/18+ boxes, policy fields and `src/server/giveaway/age-policy.ts`, or keep and rebrand the parts the answer keeps.
**Scope out:** legal text.
**Files:** `src/server/giveaway/age-policy.ts`, `src/islands/signup-form.ts`, `src/pages/api/signup.ts`, `src/copy/signup.ts`, `src/server/db/migrations/` (new), `test/helpers/waitlist-age-fixture.ts`.
**Build:** to be fixed by the answer (recorded as a Founder decisions block here).
**Security:** no age data kept beyond what the answer requires.
**Acceptance criteria:**
- The site collects exactly the age confirmations the answer names, and no others.
**Tests:** named when the answer is recorded.
**Docs:** [`../modules/giveaway.md`](../modules/giveaway.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-06 — Remove the survey
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** `survey.enabled` (removed) · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E1-02, E2-08 *(decided by the tech lead: settled by item 1 below)* · **Blocked by:** —
**References:** CI-055, CI-177
**Goal:** the post-verification survey is gone.
**Scope in:** `src/pages/api/survey.ts`, `src/server/survey/`, `src/server/db/survey-response.ts`, `src/copy/survey.ts`, the table (new migration), the flag, tests.
**Scope out:** —
**Files:** as listed.
**Build:** delete.
**Security:** survey answers are dropped with the table.
**Acceptance criteria:**
- `POST /api/survey` returns 404; the table does not exist after migrating; the flag is gone.
**Tests:** `test/removed-routes.test.mjs` (extended).
**Founder decisions (2026-12-18):**
1. **E2-06 runs after E2-08 and starts from the code E2-08 leaves.** The store hand-off export that E2-08 removes reads `survey_response` (`src/server/db/handoff.ts`), so dropping the table first would break it. E2-06 touches no hand-off code *(decided by the tech lead: settled by E2-08's Scope in and `AGENTS.md` §3 rule 20)*.
**Docs:** [`../data/model.md`](../data/model.md), [`../features/README.md`](../features/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-07 — Apply the language decision to the language layer
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `site.languages` · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** C · **Status:** blocked · **Effort:** L · **Review:** standard
**Depends on:** E1-02 · **Blocked by:** PL-OQ-04
**References:** [TD §20] · [`../open-questions.md`](../open-questions.md) PL-OQ-04 · CI-013, CI-121
**Goal:** the site's languages are exactly the founder's answer to PL-OQ-04 (recommended: English only, the layer removed).
**Scope in:** under the recommended answer: `src/copy/languages/**`, `src/components/languages/`, `config/languages.json`, `src/server/languages/`, `src/server/email/language.ts`, language routes and sitemaps (`src/pages/sitemaps/language/`), `hreflang`, the language field on forms, `scripts/ci/language-check.ts`, the flag, tests.
**Scope out:** English copy changes (E3-04 and the section tickets).
**Files:** as listed.
**Build:** to be fixed by the answer.
**Security:** —
**Acceptance criteria:**
- Under the recommended answer: no route serves another language, no page carries `hreflang` alternates, no form accepts `language`.
**Tests:** named when the answer is recorded.
**Founder decisions (2026-12-16):**
1. **Under every answer to PL-OQ-04, E2-07 deletes every legacy fixture marked `// removed by E2-07` that E1-02 created (E1-02 items 7 to 10).** These hold Valstara's reviewed translation rows, document text, e-mail and copy-module rows, and English source headers. If the answer removes the language layer, E2-07 deletes them with the tests and the check that read them. If the answer keeps languages, E2-07 replaces them with the Velskins records its recorded answer names, and points the tests and the check at those. Either way no such fixture is left for E10-05's scan. This decides nothing about which languages the site keeps. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
**Founder decisions (2026-12-17):**
2. **E2-07 owns the `X-Valstara-Language` request header under every answer to PL-OQ-04.** The leaderboard island (`src/islands/Leaderboard.astro`) sends the page language in that header, and `src/pages/api/leaderboard.ts` reads it to load copy from `src/server/languages/`, so it is part of the language layer. If the answer removes the layer, E2-07 removes the header at both ends along with it. If the answer keeps languages, E2-07 renames it to `X-Velskins-Language` at both ends. In every test that uses the header, only the spelled-out name changes and every assertion stays. This decides nothing about which languages the site keeps. *(decided by the tech lead: settled by CI-121 and this entry's Scope in)*
3. **E2-07 starts from the language layer as the E2 removals leave it.** Each earlier E2 removal has already taken its own feature's translations, language routes, language-sitemap entries, `language-check` parts and legacy fixture rows out of the layer, and E2-01 has taken the flags out of the menu (Epic E2 items 1 and 2). E2-07 applies its recorded answer to what is left. This decides nothing about which languages the site keeps *(decided by the tech lead: settled by Epic E2 items 1 and 2)*.
**Docs:** [`../architecture/overview.md`](../architecture/overview.md), [`../features/README.md`](../features/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-08 — Remove the theme toggle, the Subslush legacy and the store hand-off export
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E1-02 · **Blocked by:** —
**References:** [BG §6.4] · [ADR-010](../architecture/adr/010-dark-only.md) · CI-086, CI-104, CI-132
**Goal:** three Valstara-only pieces are gone. (The Taste Skill tooling stays: E1-06.)
**Scope in:** `src/islands/ThemeToggle.astro`, `src/islands/theme-toggle.ts`, `src/copy/theme-toggle.ts`, the light theme in `src/styles/tokens.css` and the storage write; Subslush code, copy and addresses (`subslush.com`); the store hand-off export (`src/server/subscriber/handoff*.ts`, `src/server/db/handoff*.ts`, `scripts/export-handoff.ts`, `scripts/record-handoff-freeze.ts`, `scripts/import-rehearsal.ts`, `scripts/rehearse-cutover.ts` hand-off parts); tests.
**Scope out:** the replacement partners and attributions export (E6-02); the cutover runbook (E10-06).
**Files:** as listed.
**Build:** delete; the privacy gate's storage allowlist becomes empty.
**Security:** the storage allowlist shrinks; nothing widens.
**Acceptance criteria:**
- No page writes to `localStorage` or `sessionStorage` (privacy gate).
- `grep -ri subslush src scripts config` returns nothing.
**Tests:** `test/privacy-*.test.mjs` (allowlist now empty) · `test/removed-routes.test.mjs`.
**Founder decisions (2026-12-16):**
1. **E2-08 also removes Valstara's storefront port checklist.** In the same change it deletes the test "the checklist maps every portable Markdown source to one known storefront route and back" in `test/e11-07-port-checklist.test.ts` and the legacy fixture marked `// removed by E2-08` that E1-02 created for it (E1-02 item 3). It changes no content file, no `portTarget` field and no page; those change with the tickets that own their content. An E2 ticket that deletes a content file the fixture lists before E2-08 lands removes that file's row, and its route from the expected targets, in the same change (CI-210), and changes no other assertion. The file's other tests stay. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
2. **E2-08 also removes Valstara's store-launch route-disposition check.** In the same change it deletes the test "every source page and API route has a recorded cutover disposition" in `test/e11-07-port-checklist.test.ts` and the legacy fixture marked `// removed by E2-08` that E1-02 created for it (E1-02 item 4). It writes no Velskins cutover table; E10-06 writes the Velskins runbook. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
**Founder decisions (2026-12-17):**
3. **E2-08 keeps the live privacy check in step with the emptied storage allowlist.** `infra/cloudflare/assert-live-privacy.mjs` reads `themePreference.storageKey` from `scripts/ci/privacy-allowlist.json`, and `pageFindings` allows that one key on the site's own origin. When E2-08 removes `themePreference`, the check stops reading it, and `pageFindings` takes no theme key. Any storage access or stored key on the site's origin is then a finding, and the Turnstile rules stay as they are. In `test/e12-05-cloudflare.test.mjs`, the `themeKey` policy entry goes. The two tests whose titles allow the theme key ("any cookie, Set-Cookie or storage key beyond the theme key is a finding" and "a look-alike host is not Turnstile, and the site may leave only its theme key") drop it from their titles. Where a test feeds the theme key, it now expects that key as a finding. Every other expected finding stays, so no assertion is loosened. Both files join the ticket's Files, and E2-08 reports the result of `test/e12-05-cloudflare.test.mjs` in the PR. That way E10-02 and E10-06 can rely on the live privacy check *(decided by the tech lead: settled by this entry's Build ("the privacy gate's storage allowlist becomes empty") and Security ("nothing widens"), ADR-010 and CI-210)*.
**Founder decisions (2026-12-18):**
4. **E2-08 also removes the Valstara attribution export (CI-103), and E2-03 and E2-06 wait for E2-08.** `scripts/export-attribution.ts` calls `assertCutoverEligible` from `src/server/db/handoff.ts`, which this ticket deletes. The export also reads `referral_coupon` and `retained_partner_entitlement`, which E2-03 drops, and the store hand-off export reads `milestone_award`, `referral_coupon` and `survey_response`, which E2-03 and E2-06 drop, so both run after this ticket. E2-08 therefore deletes `src/server/db/attribution-export.ts`, `src/server/partner/attribution-export.ts`, `scripts/export-attribution.ts`, the `export:attribution` script in `package.json`, `test/attribution-export.test.ts` with its entry in `scripts/ci/shard-timings.json`, and the two legacy fixtures only that test reads (`attribution-export-schema.txt` and `attribution-export-handover.txt`, marked `// removed by E6-02`). In `test/e11-7-15-partner-audit.test.ts`, "reward gating over the seeded programme: no coupon settles, only the cheap confirmation reward settles, and the export carries every coupon held" loses only its attribution-export step (the `exportAttribution` call, the assertions on what it wrote and the imports they use), ", and the export carries every coupon held" from its title, and the export clause of the file's header comment. Its reward-gating and coupon assertions stay until E2-03 removes them with their feature, and the file's other tests stay. These files join the ticket's Files. The Valstara export writes a format the main platform does not import, nothing runs it before launch, and it only reads, so no data is lost. E6-02 writes the replacement export and has nothing of the Valstara one left to remove *(decided by the tech lead: settled by this entry's Scope in, CI-103 (REMOVE), CI-104, CI-210, `AGENTS.md` §2 rule 5 and §3 rule 20)*.
5. **E2-08 drops the `subscriber.subslush_customer` column with a new migration, as part of the Subslush code it removes (CI-086).** The column marks Subslush customers. No code that stays writes it, so it is `false` on every row and no data is lost. The new migration drops the column. In the same migration it re-creates the check constraint `subscriber_erased_fields` and replaces the function `erase_subscriber_identity` exactly as `0051-erasure-constraints.sql` defines them, without the `NOT subslush_customer` condition and the `subslush_customer=false` assignment. PostgreSQL drops a check constraint together with a column it names, so the constraint must be added back. The function keeps `SECURITY DEFINER`, its `search_path` and its grants, and nothing else about erasure changes. E2-08 also removes the column from `src/server/db/admin-export.ts` and `src/server/subscriber/export-csv.ts`, so the admin CSV loses its last field. It removes the column's row from the legacy fixtures `test/fixtures/legacy/admin-csv-columns.txt` (`// removed by E8-01`) and `test/fixtures/legacy/privacy-model-inventory.txt` (`// removed by E5-16`). In `test/admin-export.test.ts` (the seeded insert, the expected header and the `csvRow` case), `test/dsr.test.ts` (the seeded update and the `retained` entry) and `test/legal-pages.test.mjs` (the `subscriberPolicyCategory` entry), only the column's own parts go, and every other assertion stays (CI-210). These files and the migration join the ticket's Files. E8-01 builds the Velskins admin CSV from what E2-08 leaves *(decided by the tech lead: settled by this entry's Scope in ("Subslush code"), CI-086, Epic E2's Goal (database objects by a new forward-only migration), ADR-007 and [`../data/model.md`](../data/model.md#migrations))*.
6. **The acceptance criterion "`grep -ri subslush src scripts config` returns nothing" covers every file except those that E2-08 may not change.** After E2-08, `subslush` may remain only in these places. (a) The merged migrations `0001-initial-schema.sql`, `0050-data-subject-rights.sql` and `0051-erasure-constraints.sql`, and the new migration from item 5, which names the column it drops. Merged migrations are never edited ([`../data/model.md`](../data/model.md#migrations)), and `src/server/db/migration.ts` refuses a migration whose checksum has changed. (b) The Valstara rules revision `src/content/giveaway-rules/VAL-GW-LAUNCH-20260925-r1.md`, its six translations under `src/content/languages/<language>/giveaway-rules/`, and the required-statement pattern in `src/server/giveaway/rules.ts` that every revision is validated against. E2-08 changes none of these. "published rules files on the base branch remain byte-for-byte unchanged" in `test/giveaway-rules-history.test.mjs` (`scripts/ci/assert-rules-append-only.mjs`) refuses any edit or deletion of a published revision, and the pattern can only go with the revision. Removing the Valstara rules content is E4-07's work (its Files, CI-046). E4-07 comes after E2-08 (E4-07 → E4-05 → E4-04 → E2-03 → E2-08), so E2-08 does not wait for it. This item does not settle how E4-07 removes a revision that the append-only check protects, or whether E10-05's scan may pass over merged migrations even though its allowlist holds no code path. Both stay with the founder, who settles them before those tickets run *(decided by the tech lead: settled by [`../data/model.md`](../data/model.md#migrations), `src/server/db/migration.ts`, E4-07's Files, CI-046 and `AGENTS.md` §3 rule 20)*.
7. **E2-08 makes the website dark-only and leaves `src/styles/tokens.css` to E3-01.** ADR-010 splits the work: "E2-08 removes the toggle; E3-01 removes the light tokens", and `src/server/email/template-layout.ts` reads both the bare `:root` block and `:root[data-theme='dark']` from `tokens.css`. So the scope-in phrase "the light theme in `src/styles/tokens.css`" means the website's light rendering, not the token declarations. `src/layouts/BaseLayout.astro` writes `data-theme="dark"` on `<html>` in the server-rendered markup, so every page, with or without JavaScript, renders dark from its first frame. The layout loses the `themeToggle` prop, the `ThemeToggle` import and slot, and the `themeBootstrapScript` inline script; `src/layouts/legal-page.astro` and `src/pages/partners/index.astro` lose `themeToggle={false}`. E2-08 deletes `src/islands/ThemeToggle.astro`, `src/islands/theme-toggle.ts`, `src/copy/theme-toggle.ts`, its translations and entries under the E2 language-layer decision, `test/theme-toggle.test.ts` and `test/theme-toggle-rendered-page.test.mjs` with their `scripts/ci/shard-timings.json` entries. `src/styles/tokens.css`, `test/tokens.test.mjs` and `test/email-layout.test.ts` do not change; E3-01 retires the light tokens and E7-01 the e-mail's light rendering. `test/helpers/site-theme.mjs` loses `themeStorageKey` and `chooseDark`, and `connectBrowser` returns the connected browser without the storage step; `markDark` stays. In surviving tests, a case whose subject is the toggle, its script, its storage key or the website rendering light is deleted (among them the two theme-toggle cases in `test/motion-system.test.mjs`), and a test title or island list that names the toggle loses it. A test that runs "in both themes" keeps both passes and every dark assertion; only an assertion that expects a light value on the website goes. The layout-check harness, its closed width and theme set, and every contrast, axe and layout threshold stay as they are. Every deleted case and changed title is listed in the PR, and any other test change stops for a decision *(accepted under the standing rule for questions the documents settle: ADR-010, this entry's Scope in and Security, CI-132 and E3-01's Scope)*.
8. **The Tests line's `test/privacy-*.test.mjs` means the existing privacy suites, and only the theme entry leaves the privacy notices and their fixtures.** No file matches `test/privacy-*.test.mjs`. The tests that prove the storage removal are `test/security-gates.test.mjs`, `test/storage-inventory.test.mjs`, `test/legal-pages.test.mjs`, `test/e12-05-cloudflare.test.mjs` (item 3) and `test/removed-routes.test.mjs`, and E2-08 runs and reports all five. `scripts/ci/privacy-allowlist.json` loses `themePreference`, and `scripts/ci/security-gates.mjs` stops reading it, so any `localStorage` or `sessionStorage` use in the site's code is a finding; the `thirdPartyRequests` Turnstile entry and its disclosure contract stay unchanged. A gate fixture in `test/fixtures/security/gates.json` that writes storage still expects a finding; where its expected finding names the allowed theme key, it names the write instead, and no fixture stops being a finding. `test/storage-inventory.test.mjs` and `test/e11-05-page-inventory.test.mjs` lose only the `themePreference` key, row and path. In `src/content/privacy.md`, `src/content/privacy-storage.md` and their translations under `src/content/languages/<language>/`, only the theme-preference entry or passage goes, with the matching rows in `test/fixtures/legacy/reviewed-translations/`; every Turnstile entry stays, and nothing else in the legal text changes (E5-16 rewrites the rest). In `test/legal-pages.test.mjs` only the theme assertions go. These files join the ticket's Files. No new privacy test file is added *(accepted under the standing rule for questions the documents settle: this entry's Build and Security, item 3, ADR-010, ADR-002 and CI-210)*.
9. **Partner intake loses both Valstara hand-off freeze checks with the export.** `src/server/partner/intake.ts` calls `lockHandoffFreeze` and `isHandoffFrozen` from `src/server/db/handoff.ts` in `recordPartnerIntake` and in the queued-work run. The freeze is an `audit_log` row (`action = 'handoff.frozen'`) written only by `scripts/record-handoff-freeze.ts` and `src/server/subscriber/handoff-freeze.ts`, which this ticket deletes, so no Velskins database can hold it. E2-08 removes the import, the two lock-and-check pairs and the "Partner intake is frozen." refusal, and the intake freeze cases go with `test/handoff.test.ts`. Every other intake safeguard stays unchanged: the address lock, the rate-limit buckets, the subject lock against erasure, the claim, the batch limit and the expiry purge, with their tests. The Velskins launch freeze is E6-03's work, under PL-OQ-15, and E2-08 builds none of it *(accepted under the standing rule for questions the documents settle: this entry's Scope in (`src/server/db/handoff*.ts`), E6-03's Scope, `AGENTS.md` §2 rule 5 and §5)*.
10. **E2-08 deletes `scripts/rehearse-cutover.ts` whole.** Every step it runs (closing signup, the final reminder, verification, the backup, the route cutover and the database write restrictions) rehearses Valstara's store hand-over, so its "hand-off parts" are the whole script. `scripts/import-rehearsal.ts`, `src/server/db/handoff-rehearsal.ts` and `src/server/subscriber/handoff-rehearsal.ts` go with it. `scripts/cutover-check.ts`, the final-reminder, verification and backup code, and their own tests stay unchanged; E10-06 writes the Velskins rehearsal and runbook. In `test/compose-names.test.mjs`, only the block that reads `scripts/rehearse-cutover.ts` and asserts its pgBackRest `backup` and `info` stanzas goes; the `archive_command` stanza assertion and every other assertion stay *(accepted under the standing rule for questions the documents settle: this entry's Scope in and Scope out, E10-06's Scope and `AGENTS.md` §5)*.
11. **E2-08 corrects ADR-007 so the Taste Skill tooling is no longer listed as removed.** The phrase "; the Taste Skill tooling" leaves the removed list in the Decision of `docs/architecture/adr/007-removed-valstara-features.md`, in this PR, and nothing else in the ADR changes. This entry's Goal says "The Taste Skill tooling stays: E1-06", the plan wins over a document that disagrees (§0), and docs change in the same PR (`AGENTS.md` §3 rule 18). The tooling itself is not touched *(accepted under the standing rule for questions the documents settle: this entry's Goal, E1-06, plan §0 and `AGENTS.md` §3 rule 18)*.
12. **The storage-inventory negative case plants its forbidden write at the fixture's own path, as the security-gate harness does.** Once `src/islands/theme-toggle.ts` is deleted, "a planted second storage write fails the inventory reconciliation and the security-gate fixture" in `test/storage-inventory.test.mjs` can no longer replace that file's content. It now removes any scanned file at `fixture.path` and appends `{ path: fixture.path, content: fixture.content }` to the list it passes to `reconcileInventory`. The `inventory-second-write` and `theme-storage-second-key` entries in `test/fixtures/security/gates.json` keep their path, content and diagnostic and still expect a `[cookie-storage]` finding; the diagnostic assertion and the `assert.throws` with its message stay. No fixture stops being a finding *(accepted under the standing rule for questions the documents settle: item 8, this entry's Security and `AGENTS.md` §7)*.
13. **The private partner dashboard and flyer must ship no executable script.** In `test/e11-05-page-inventory.test.mjs`, the `/partners/dashboard` and `/partners/dashboard/flyer` block asserts that `scripts.length` is `0`, with the message "`${path} must ship no executable script`", and its two `scripts.some(...)` theme-script assertions go. Every header, `page-view.js`, token-field, cookie, storage and Turnstile assertion in the block stays. The two storage filters lose the `valstara-theme` exemption: a page without a protected form may access no storage at all (message "`${path} without a protected form accessed browser storage`"), and a page with one may access only the Turnstile key on the Turnstile origin. The title "E11.7-15 crawls every partner programme state of the seeded programme: no cookie, no storage beyond the theme and Turnstile, no third party beyond Turnstile" loses "the theme and" *(accepted under the standing rule for questions the documents settle: item 8, this entry's Build and Security, ADR-002 and ADR-010)*.
14. **Surviving shared tests lose only their dependence on the toggle, and keep everything they test besides it.** Item 7's rule applies, file by file. `test/accessibility.test.mjs` loses the wait for the toggle button and the toggle's stop in any expected focus order; its tab-order assertions stay. `test/interface-primitives.test.mjs` loses the `themeToggleCopy` import, the `valstara-theme-toggle button` selectors and measurements in its star, button and motion checks, and the toggle mount in `test/fixtures/interface-primitives/src/pages/sheet.astro`; every other selector, check and threshold stays. `test/layout-rendered-page.test.mjs` loses the toggle in its menu, header geometry and Join-transition checks (including the `inToggle` classification and the `['/', 'valstara-theme-toggle button']` entry) and the assertions whose subject is the toggle. `test/document-pages-rendered.test.mjs`, "these pages ship no client JavaScript beyond the page-view emitter and theme toggle", becomes "these pages ship no client JavaScript beyond the page-view emitter": the `theme-toggle.ts` import and the rules-route branch that strips the toggle's scripts and element go, so the no-`<script` assertion now holds on the rules routes too, and `/<valstara-(?!theme-toggle)/u` becomes `/<valstara-/u`. In `test/landing-rendered-page.test.mjs`, `test/layout-rendered-page.test.mjs` and `test/leaderboard-rendered-page.test.mjs`, the theme-script filter stays and its count assertion expects `0` ("no theme script ships") in place of `2`; every other script count stays. `test/astro-inline-assets.test.mjs` loses the toggle's asset entry; `test/layout.test.mjs` the `ThemeToggle` import expectation; `test/leaderboard-island.test.ts`, `test/survey-page.test.mjs` and `test/e11-7-15-partner-audit.test.ts` the `ThemeToggle.astro` island entry; `test/e11-7-15-partner-audit.test.ts` also the `` `valstara-theme` `` storage entry; and `test/e11-7-15-partner-browser.test.mjs` the `valstara-theme-toggle` element entry and its skip condition. `test/member-leaderboard-final-design-rendered.test.mjs` and `test/partner-flyer-rendered.test.mjs` lose the `valstara-theme` storage exemption, so any stored key is a finding. Both passes of every "both themes" test and every contrast, axe, layout and timing threshold stay. If a surviving assertion fails after these changes, stop and report. Every changed file and case is listed in the PR as a named rewrite *(accepted under the standing rule for questions the documents settle: item 7, item 8, E2-02 item 5's shared-file rule and CI-210)*.
15. **E2-08 deletes the storefront stylesheet fixture and the one token test that reads it.** `test/fixtures/legacy/storefront-stylesheet.txt` is marked `// removed by E2-08`, and [`../testing/strategy.md`](../testing/strategy.md) assigns it to E2-08 as part of the store hand-off removal (CI-210). E2-08 deletes that fixture, the `tokenContractPath` constant and the case "the port checklist names the storefront target for the verbatim token file" in `test/tokens.test.mjs`. Item 7's "`test/tokens.test.mjs` does not change" holds for every other line of the file: every token assertion stays, and E3-01 still rewrites the token suite. The strategy table row is updated in the same PR *(accepted under the standing rule for questions the documents settle: the fixture's marker, `docs/testing/strategy.md`, E1-02 items 1 and 3 and CI-210)*.
16. **The six hand-off audit action names whose writers E2-08 deletes are retired.** `handoff.frozen`, `handoff.bonus_entries_voided`, `handoff.discount_voided`, `handoff.discount_carried`, `handoff.coupon_carried` and `handoff.rewards_recomputed` leave `src/server/audit/actions.ts` and the expected list in `test/audit.test.ts`. `handoff.final_reminders_queued` stays with the final-reminder code (item 10). No migration, `audit_log` row or permission changes, and the audit log stays append-only *(accepted under the standing rule for questions the documents settle: Epic E2's Goal, CI-104 (REMOVE), `AGENTS.md` §2 rule 5 and §3 rule 10)*.
17. **Registered stand-in P-001: the privacy notices say "one browser-storage entry" until the founder decides the wording.** Build option A: in `src/content/privacy.md`, `src/content/privacy-storage.md`, their six translations and the matching rows of `test/fixtures/legacy/reviewed-translations/`, change only "two browser-storage entries" to the singular count and the words its grammar forces, with every other word unchanged, and refresh the English source hashes as item 8 already requires. Put a `<!-- FOUNDER-INPUT P-001 -->` comment next to the sentence in the two English sources (`src/content/privacy.md` line 60, `src/content/privacy-storage.md` line 7) only if the build and language checks accept it unchanged; otherwise leave it out and name those files and lines in the P-001 row. Add the P-001 row to [`../open-questions.md`](../open-questions.md) §6 against PL-OQ-14. The founder supplies later: whether the privacy notice and the storage page may say "one browser-storage entry" (in English and the six translations) now that the theme setting is gone, or other wording, until the legal pages are replaced before launch (PL-OQ-14, E5-16). PL-OQ-14 stays open *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
18. **The layout test expects the one script the shell still ships, and no island.** In `test/layout.test.mjs`, "the layout ships only the theme toggle island and no other client script" becomes "the layout mounts no island and ships only its JSON-LD script". The island-import list expects `[]` in place of the `ThemeToggle` import. `scripts.length` expects `1` in place of `2`. The three `scripts[0]` assertions (`is:inline`, `type="application/ld+json"` and `set:html={jsonLd(organisationData())}`) and the no-`client:` assertion stay. The two `scripts[1]` assertions on `themeBootstrapScript` go with the bootstrap, and the two comments lose the toggle and the bootstrap. No other line of the file changes *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
19. **The privacy-notice test checks the one remaining inventory row, and an empty storage allowlist.** In `test/legal-pages.test.mjs`, "the privacy notice publishes the Turnstile storage entries" (the named rewrite of 2026-12-18) expects `entries.length` to be `1`, with the message "the inventory must have one entry". The allowlist-key filter `/storage|themePreference/iu` expects `[]`, so the allowlist holds no storage key (this entry's Build). The three `entries[0]` theme assertions (key, local storage and purpose) go. The Turnstile assertions on the key, `origin`, `scope`, "Cloudflare local storage" and "secure a form" stay unchanged and read `entries[0]` in place of `entries[1]`. No other assertion in the file changes, apart from item 5's `subscriberPolicyCategory` entry *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
20. **E2-08's new migration joins the database suite's pinned migration lists.** Item 5's forward-only migration takes the next free number after the last migration on `origin/main` when E2-08 merges (`0079-…` on today's base; if `main` gains a migration first, it is renumbered to follow it). In `test/db.test.ts`, "migrations run once, record checksums, and reproduce the initial schema with the giveaway rules version from an empty database" appends its file name to the `initialRun` and `ledger` lists, and "the migration runner is idempotent across a seeded range of repeat counts" appends it to its ledger list and expects `appliedCount` to be `79` (or the matching count). The exact-order, checksum, `applied_by_release`, repeat-run, table-list and every other assertion in the file stay *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
21. **The two surviving cases that compare the light and dark browser preferences now expect the same dark page.** In `test/landing-themes.test.mjs`, "the landing page renders every section, in light and dark, at both extremes" becomes "the landing page renders every section, under a light and a dark browser preference, at both extremes"; its closing `assert.notEqual(backgroundsByTheme.light, backgroundsByTheme.dark)` becomes `assert.equal(...)`, and its comment becomes "The site is dark-only (ADR-010): the browser preference does not change the ground." Both passes, the measurement and every heading, FAQ, form and overflow assertion stay. In `test/accessibility.test.mjs`, "legal pages fit mobile and desktop, and stay light for a dark system setting" becomes "legal pages fit mobile and desktop, and render the same for a light and a dark system setting", and the comment above the equality assertion becomes "The site is dark-only (ADR-010): the system setting does not change these pages."; both passes, the heading, overflow and background-equality assertions stay. If either case fails after item 7, stop and report *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
22. **The compact-header Join keyboard path loses the toggle's Tab stop in Chromium.** In `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero", the Chromium `tabLimit` changes from `5` to `4`, because the toggle was the compact menu's last stop before Join (item 7) and item 14 removes the toggle's stop from every expected focus order. The comment, Firefox's bound of `14` with its early stop on `:focus`, the `:focus-visible` assertion on Join, the open-menu count, the `#join` navigation, the visible e-mail focus assertion with its message, both geometry assertions and the closed-menu count stay. No bounded search is added for Chromium. If the fourth Tab in Chromium does not leave Join focus-visible, or the case fails for any other reason, stop and report *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
23. **The compact menu stays script-free: after a resize to desktop width an open menu is hidden by the layout's styles, not closed by a script.** The only code that closed an open compact menu on a resize was the toggle's own listener in `src/islands/ThemeToggle.astro`, which closed it so the toggle could move into the header row; it goes with the toggle (item 7). E2-08 adds no script for the menu: the shell ships only its JSON-LD script (item 18), the private dashboard and flyer ship none (item 13), and "nothing loads to drive a small-screen menu" in `test/layout-rendered-page.test.mjs` stays true, as it already is on the pages without the toggle. No style rule in `src/layouts/BaseLayout.astro` changes; the comment above the desktop `display: contents` rule no longer names the theme control. In `test/layout-rendered-page.test.mjs`, "resizing an open compact menu keeps the theme toggle inside the desktop header" becomes "resizing an open compact menu to desktop width hides it behind the desktop navigation". The toggle locator, the wait for its custom element, the toggle geometry wait, the `Space` press and the `data-theme` assertion go. The context, the Turnstile stub, opening the menu from the Menu button, `menu.waitFor()` and the `:popover-open` `true` assertion stay. After the resize to 1024 × 844, the case waits (3000 ms timeout, as now) until the header's `.site-nav` has a height above 0 and lies within the header's top and bottom, and asserts `await menu.isVisible()` is `false` in place of the `:popover-open` `false` assertion. It asserts nothing about the menu when the viewport narrows again. If the case fails, stop and report *(decided by the tech lead under the founder's standing rule of 2026-12-02)*.
24. **The authenticated admin-export case loses the dropped column's value from its two row patterns.** In `test/admin-export.test.ts`, "the authenticated export reconciles the handoff set and records actor and row count", the `,true` that ends `/2026-10-06T12:00:00\.000Z,v1,signup,wave-2,true/u` and `/,,wave-2,true/u` is the seeded `subslush_customer` value that item 5 removes. The two patterns become `/2026-10-06T12:00:00\.000Z,v1,signup,wave-2\r\n/u` and `/,,wave-2\r\n/u`, so each still asserts the consent fields, the access window and that the row ends there. The title, the 401 and 200 checks, the headers, the line count, the header equality, the included and excluded addresses, the forbidden-column check and every audit assertion stay. If either pattern does not match, stop and report *(accepted under the standing rule for questions the documents settle: item 5 and CI-210)*.
25. **The rendered document suite re-records the two privacy files that items 8 and 17 edit.** In `test/document-pages-rendered.test.mjs`, `recordedContent` sets the SHA-256 of `src/content/privacy.md` and `src/content/privacy-storage.md` to the hashes of those files as E2-08 commits them (`bda5e4c95b2d85338e077efcf7aac466d4931c5aeda93d9a0bf74a95a9e2d23f` and `afa639c69519a2ca5b062e0999e3a10e60bc21a59d21233f7fd8ed456b859734` at `cfc745c`), and the comment above the map gains one sentence: "E2-08 re-records the privacy notice and the storage page: the theme-preference entry goes (ADR-010) and the count becomes singular (stand-in P-001)." The theme row's removal under item 8 changes these bytes on its own; the re-record follows the map's own practice and approves no wording, so P-001 and PL-OQ-14 stay open and the pins are re-recorded again when the founder's wording replaces it. Every other pinned file, the "byte-identical" assertion and every rules-article check stay. If any other pinned file differs, stop and report *(accepted under the standing rule for questions the documents settle: items 8 and 17 and the re-record practice in the test's header comment)*.
26. **The tech lead removes the expired picomatch allowlist entry on `main`; E2-08 changes no dependency file and takes the fix by merging `main`.** `npm run security` and the dependency cases in `test/security-gates.test.mjs` fail on `main` (f3e9d18) and on this branch because the only entry in `scripts/ci/dependency-allowlist.json` (picomatch, advisory 1247710, GHSA-fc5q-39xc-vjpf) expired on 2026-12-18. GitHub withdrew that advisory on 2026-11-18, `npm audit` reports no advisory, and no patched picomatch release exists, so there is no dependency to update and no exception to renew. As for the semver advisory (E1-02 item 12), the tech lead lands on `main` a change that deletes that entry and leaves `"allowlist": []`: no `package.json` or `package-lock.json` change, no new or renewed entry, and no change to `scripts/ci/security-gates.mjs`, `test/fixtures/security/gates.json` or any assertion. The picomatch reachability tests in `test/security-gates.test.mjs` stay, and only the comment above them may be reworded to say the entry was removed after the advisory was withdrawn. E2-08 changes no dependency, `package-lock.json` or `scripts/ci/dependency-allowlist.json`; once the fix is on `main` it merges `origin/main` without force-pushing and reruns its pre-push checks. If `npm audit` then reports any advisory, or the security gate fails for any other reason, it stops and reports. The pull request still merges only with every check green. *(accepted under the standing rule for questions the documents settle)*
**Named test rewrite (founder-authorised 2026-12-16):** `test/e11-07-port-checklist.test.ts`, "the checklist maps every portable Markdown source to one known storefront route and back": deleted with its legacy fixture, because Velskins ports no content to the storefront (ADR-012); the file's other tests stay unchanged.
**Named test rewrite (founder-authorised 2026-12-16):** `test/e11-07-port-checklist.test.ts`, "every source page and API route has a recorded cutover disposition": deleted with its legacy fixture, because the cutover table it checked was part of Valstara's store hand-over (item 2); the file's other tests stay unchanged.
**Named test rewrite (founder-authorised 2026-12-18):** `test/legal-pages.test.mjs`, "the privacy notice publishes the theme and Turnstile storage entries": becomes "the privacy notice publishes the Turnstile storage entries" and loses only its theme-key assertions, because the theme preference is no longer stored (item 8); every Turnstile assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/compose-names.test.mjs`: loses only the block that reads `scripts/rehearse-cutover.ts` and asserts its `backup` and `info` stanzas, because the script is deleted (item 10); the `archive_command` stanza assertion and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/storage-inventory.test.mjs`, "a planted second storage write fails the inventory reconciliation and the security-gate fixture": the fixture is appended at its own path in place of replacing the deleted toggle file's content, because that file no longer exists (item 12); the fixture, the diagnostic assertion and the rejection assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/e11-05-page-inventory.test.mjs`: the private dashboard and flyer block expects zero executable scripts in place of the two theme scripts, the storage filters lose the `valstara-theme` exemption, and the E11.7-15 crawl title loses "the theme and", because the toggle and its stored key are gone (item 13); every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/accessibility.test.mjs`, `test/interface-primitives.test.mjs` (with `test/fixtures/interface-primitives/src/pages/sheet.astro`), `test/layout-rendered-page.test.mjs`, `test/document-pages-rendered.test.mjs`, `test/landing-rendered-page.test.mjs`, `test/leaderboard-rendered-page.test.mjs`, `test/astro-inline-assets.test.mjs`, `test/layout.test.mjs`, `test/leaderboard-island.test.ts`, `test/survey-page.test.mjs`, `test/e11-7-15-partner-audit.test.ts`, `test/e11-7-15-partner-browser.test.mjs`, `test/member-leaderboard-final-design-rendered.test.mjs` and `test/partner-flyer-rendered.test.mjs`: lose only the toggle selectors, waits, measurements, script, asset and island entries and the `valstara-theme` storage exemptions exactly as item 14 lists, and the document-pages title loses "and theme toggle"; every independent assertion, both theme passes and every threshold stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/tokens.test.mjs`, "the port checklist names the storefront target for the verbatim token file": deleted with `tokenContractPath` and `test/fixtures/legacy/storefront-stylesheet.txt`, because the storefront hand-off it checked is removed (item 15); every other test in the file stays unchanged.
**Named test rewrite (founder-authorised 2026-12-18):** `test/audit.test.ts`: the expected action list loses the six retired hand-off actions (item 16); `handoff.final_reminders_queued` and every other entry and assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/layout.test.mjs`, "the layout ships only the theme toggle island and no other client script": becomes "the layout mounts no island and ships only its JSON-LD script", expects no island import and one script, and loses the two bootstrap-script assertions, because item 7 deletes the toggle and its bootstrap (item 18). The JSON-LD and no-hydration assertions stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/legal-pages.test.mjs`, "the privacy notice publishes the Turnstile storage entries": expects one inventory row and an empty storage-allowlist key list, and reads every Turnstile assertion from the first row, because the theme row and `themePreference` are gone (item 19). Every Turnstile assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/db.test.ts`, "migrations run once, record checksums, and reproduce the initial schema with the giveaway rules version from an empty database" and "the migration runner is idempotent across a seeded range of repeat counts": the three pinned migration lists gain item 5's new migration and the applied count rises by one, because removals are new forward-only migrations (item 20); every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-themes.test.mjs`, "the landing page renders every section, in light and dark, at both extremes", and `test/accessibility.test.mjs`, "legal pages fit mobile and desktop, and stay light for a dark system setting": retitled for the browser preference, the landing background inequality becomes equality and the legal comment describes the dark-only site, because ADR-010 allows no light variant (item 21); both passes and every other assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/landing-themes.test.mjs`, "header Join retains the signup email focus from below the hero": Chromium's fixed Tab count to Join drops from five to four, because the toggle's stop in the compact menu is gone (item 22); Firefox's bound and every assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/layout-rendered-page.test.mjs`, "resizing an open compact menu keeps the theme toggle inside the desktop header": becomes "resizing an open compact menu to desktop width hides it behind the desktop navigation", waits for the desktop navigation inside the header in place of the toggle, and asserts the menu is not visible in place of closed, because the toggle's resize listener that closed it is deleted and the menu takes no script (item 23); opening the menu and its open assertion stay.
**Named test rewrite (founder-authorised 2026-12-18):** `test/admin-export.test.ts`, "the authenticated export reconciles the handoff set and records actor and row count": the two consent-row patterns lose the trailing `,true` of the dropped `subslush_customer` column and end at the row break (item 24); every other assertion stays.
**Named test rewrite (founder-authorised 2026-12-18):** `test/document-pages-rendered.test.mjs`, "no content file changed: every recorded file is byte-identical": the pins for `src/content/privacy.md` and `src/content/privacy-storage.md` are re-recorded with a dated comment line, because items 8 and 17 edit those files (item 25); every other pin and assertion stays.
**Docs:** [`../architecture/overview.md`](../architecture/overview.md), [`../security/threat-model.md`](../security/threat-model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E3 — Brand foundation

**Goal:** the Crimson Ledger tokens, fonts, copy layer and primitives from the Brand Guidelines, so every later page is built on them. *5 tickets; one is blocked.*

**Exit criteria:** no Valstara colour or font in the repository; the forbidden-word scan covers BG §4.4; primitives restyled.

### E3-01 — Crimson Ledger design tokens
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** design system
**Milestone:** 3 Brand foundation · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E2-08 · **Blocked by:** —
**References:** [BG §6.1 – §6.5] · [`../brand/tokens.md`](../brand/tokens.md) · [`../sources/main-platform/tokens.md`](../sources/main-platform/tokens.md) · CI-130, CI-134
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** `src/styles/tokens.css` holds exactly the Velskins tokens; the dark theme is the only theme.
**Scope in:** colour, rarity, radius, spacing, shadow and motion tokens; contrast-pair table as a test; the literal-value check kept.
**Scope out:** fonts (E3-02); components (E3-05 and E5).
**Files:** `src/styles/tokens.css`, `src/styles/motion.css`, `scripts/ci/literal-values.mjs` (allowlist), `test/tokens.test.mjs`.
**Build:** values exactly as BG §6.2 and the main tokens file; variable names as the main tokens file (`--ink-900` …).
**Security:** —
**Acceptance criteria:**
- Every token in [`../brand/tokens.md`](../brand/tokens.md) exists with its exact hex; no Valstara hex (`../00-valstara-prelaunch-review.md` §5) remains anywhere in `src/`.
- Each allowed text pair meets its contrast ratio; a disallowed pair used in a component fails the test.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/tokens.test.mjs` (rewritten).
**Docs:** [`../brand/tokens.md`](../brand/tokens.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E3-02 — Self-hosted Schibsted Grotesk, IBM Plex Sans and IBM Plex Mono
**Model:** Opus 5.5 — Low · **Priority:** High · **Flag:** — · **Area:** design system
**Milestone:** 3 Brand foundation · **Lane:** B · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E3-01 · **Blocked by:** — (OQ-41 affects only the mono font; IBM Plex Mono is the default)
**References:** [BG §6.6] · main OQ-41 · CI-131, CI-207
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the three brand fonts, self-hosted, replace Instrument Sans and JetBrains Mono.
**Scope in:** WOFF2 subsets (Latin and Latin Extended), `@font-face` with `font-display: swap`, metric-matched fallbacks, `--font-display`, `--font-body`, `--font-mono`, tabular figures; licence files (SIL OFL 1.1).
**Scope out:** —
**Files:** `public/fonts/*`, `src/styles/tokens.css`, `src/layouts/BaseLayout.astro` (preload), `public/fonts/LICENSES.md`.
**Build:** as above; no font is requested from a third party.
**Security:** —
**Acceptance criteria:**
- Only the three families are loaded; no request leaves the origin for a font (privacy gate).
- Numbers render with tabular figures.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/fonts.test.mjs` (updated).
**Docs:** [`../brand/tokens.md`](../brand/tokens.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E3-03 — Logo mark, favicon and touch icon
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** design system
**Milestone:** 3 Brand foundation · **Lane:** B · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E3-01 · **Blocked by:** PL-OQ-11
**References:** [BG §6.9] · founder note (logo is a placeholder) · CI-135, CI-205
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the founder's final logo files in the header, favicon and touch icon.
**Scope in:** `src/components/brand-lockup.astro` with the supplied SVG; `public/favicon.*`, touch icon, `public/images/brand/*`.
**Scope out:** the text wordmark used until then (E5-01).
**Files:** as listed.
**Build:** use the supplied files exactly; check 16 px and 48 px rendering (BG §6.9).
**Security:** SVGs sanitised (no scripts, no external references).
**Acceptance criteria:**
- The supplied mark renders in the header and as favicon; no mock-up logo is used.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/brand-assets.test.mjs` (new: files exist, SVG has no script or external reference).
**Docs:** [`../brand/tokens.md`](../brand/tokens.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E3-04 — The Velskins copy layer, forbidden words and required phrases
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** copy
**Milestone:** 3 Brand foundation · **Lane:** C · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E1-05 · **Blocked by:** —
**References:** [BG §4, §5, §9.2] · [`../brand/copy-rules.md`](../brand/copy-rules.md) · CI-015, CI-215
**Goal:** the copy layer's shared files carry Velskins voice, and CI refuses forbidden words and Valstara strings.
**Scope in:** `src/copy/layout.ts`, `primitives.ts`, `error-pages.ts`, `security.ts`, `seo.ts` (titles and descriptions), the required phrases as named constants; `scripts/forbidden-copy.json` with BG §4.4's list (whole words, case-insensitive, also inside negations) and Valstara terms; the scan over `src/copy`, `src/content` and the built HTML.
**Scope out:** section copy (each E5 ticket); e-mail copy (E7).
**Files:** as listed; `scripts/ci/security-gates.mjs` (scan wiring).
**Build:** strings per [`../brand/copy-rules.md`](../brand/copy-rules.md); every factual string has a source comment.
**Security:** —
**Acceptance criteria:**
- The scan fails on each forbidden word (a fixture per word) and on `valstara`.
- "Verify the exact URL: velskins.com" and "We will never ask for your Steam API key." exist once as constants.
**Tests:** `test/forbidden-copy.test.mjs` (rewritten).
**Docs:** [`../brand/copy-rules.md`](../brand/copy-rules.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E3-05 — Interface primitives restyled to Crimson Ledger
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** design system
**Milestone:** 3 Brand foundation · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E3-01, E3-02 · **Blocked by:** —
**References:** [BG §6.1, §6.7, §6.8] · [`../design/design-spec.md`](../design/design-spec.md) §6 · CI-133
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** buttons, chips, cards, fields, inputs, checkboxes, selects, accordion, text links and icons follow BG.
**Scope in:** `src/components/{button,card,pill,field,input,checkbox,select,accordion,text-link,icon,icon-tile,container,section}.astro`; chip variants neutral/verified/pending/error; rarity edge on card; focus ring; disabled and busy states.
**Scope out:** sections and pages (E5).
**Files:** as listed.
**Build:** per design spec §6; no literal values.
**Security:** —
**Acceptance criteria:**
- Each primitive's states render with the token values in the design spec; focus is visible on every interactive primitive; axe passes on the primitives page.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/interface-primitives.test.mjs` (updated).
**Docs:** [`../design/design-spec.md`](../design/design-spec.md) (mark implemented).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E4 — Content and flows

**Goal:** the Velskins joining flow (Steam sign-in, then a verified e-mail), referral codes and attribution by SteamID64, the partner program, Giveaway 1, the launch date, the comparison engine, and the Giveaway 2 and competition data. *12 tickets; six are blocked.*

**Exit criteria:** a visitor signs in with Steam, verifies an e-mail and gets a referral link; a friend who uses it is attributed once, by SteamID64; the comparison engine computes exact minor-unit payouts.

### E4-01 — Steam OpenID sign-in and the member session
**Model:** Opus 5.5 — High · **Priority:** Highest · **Flag:** `auth.steam` (new, default on) · **Area:** identity
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** todo · **Effort:** L · **Review:** human
**Depends on:** E1-04, E1-05 · **Blocked by:** —
**References:** [TD §17] · [BP §8.4] · [ADR-001](../architecture/adr/001-steam-openid-identity.md), [ADR-002](../architecture/adr/002-member-session.md) · `docs/verification/VF-01-steam-openid.md` · CI-009, CI-010, CI-015, CI-057, CI-182, CI-194, CI-213
**Goal:** a visitor signs in with Steam, and the site knows their SteamID64 through a secure session.
**Scope in:** a `SteamOpenIdProvider` in a new `src/server/steam/` provider module (endpoint, return URL, realm, `check_authentication`, claimed-ID regex from VF-01); routes `POST /auth/steam/start` and `GET /auth/steam/callback`; nonce replay store (table `openid_nonce`, expiry); session table `member_session` (token hash, SteamID64, created, last seen, expiry, rotation); cookie `__Host-velskins_session` HttpOnly, Secure, SameSite=Lax, Path=/; CSRF token for session-authenticated writes; sign-out; signed `state` carrying the referral capture through the round trip; `/me` and `/api/me/*` authenticated by session (replacing the status link).
**Scope out:** the e-mail step (E4-02); profile data (E4-03); page design (E5).
**Files:** `src/server/steam/openid.ts`, `src/server/steam/index.ts`, `src/server/steam/AGENTS.md` (new), `src/server/session/` (new module with `AGENTS.md`), `src/pages/auth/steam/start.ts`, `src/pages/auth/steam/callback.ts`, `src/pages/auth/sign-out.ts` (new), `src/middleware.ts`, `src/pages/me.astro`, `src/pages/api/me/*.ts`, `src/server/db/member-session.ts`, `src/server/db/openid-nonce.ts`, migration (new), `src/copy/security.ts`, `scripts/ci/privacy-allowlist.json` (the one cookie).
**Build:** per ADR-001 and ADR-002. The callback verifies with Steam before trusting any parameter; failure redirects to `/` with a generic error state. Session lifetime and idle timeout from settings (`session.maxAgeDays`, `session.idleDays`). The status-link mechanism (`src/server/verification/status-link.ts`, `status_link` e-mail) is removed.
**Security:** token stored as SHA-256 hash; rotation on sign-in; constant-time comparison; open-redirect-proof return URL; nonce single use; rate limit on start and callback; the privacy gate allows exactly this cookie.
**Acceptance criteria:**
- A valid Steam response creates a session; a forged, replayed, expired or tampered response creates none (one test each).
- The SteamID64 is stored and compared as text; a test proves a 17-digit ID above 2^53 round-trips unchanged.
- The session cookie has the exact attributes above; no other cookie is set by any page (privacy gate).
- `/me` without a session shows the signed-out state; with a session shows the member.
**Tests:** `test/steam-openid.test.ts` (new) · `test/member-session.test.ts` (new) · `test/privacy-cookies.test.mjs` (updated).
**Docs:** [`../modules/identity.md`](../modules/identity.md), [`../api/README.md`](../api/README.md), [`../data/model.md`](../data/model.md), [`../security/threat-model.md`](../security/threat-model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-02 — Membership keyed by SteamID64, with the e-mail step and double opt-in
**Model:** Opus 5.5 — High · **Priority:** Highest · **Flag:** `signup.enabled` · **Area:** identity
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** todo · **Effort:** L · **Review:** human
**Depends on:** E4-01 · **Blocked by:** —
**References:** [BP §8.4] · [BG §7.4] · [`../design/design-spec.md`](../design/design-spec.md) §4.4 · CI-001 – CI-008, CI-113, CI-170, CI-171, CI-183, CI-184, CI-190, CI-223
**Goal:** a signed-in visitor gives an e-mail, verifies it, and becomes a verified member.
**Scope in:** `subscriber` gains `steam_id64` (unique, text), e-mail becomes nullable until the e-mail step; the `POST /api/signup` route becomes the session-authenticated e-mail step (Turnstile, CSRF, normalisation, blocklist, MX, uniqueness of verified e-mail across members); verification, reminder ladder, expiry and resend kept; marketing opt-in kept separate; the `JoinBlock` island (replacing `SignupForm`) with the states in design spec §4.4; DSR export and erasure include Steam data and sessions.
**Scope out:** Steam profile data (E4-03); visual design of the sections (E5-04, E5-13); e-mail template copy (E7-02).
**Files:** `src/server/subscriber/signup.ts`, `src/server/subscriber/*.ts`, `src/server/db/subscriber.ts`, `src/server/verification/*.ts`, `src/pages/api/signup.ts`, `src/pages/api/resend-verification.ts`, `src/pages/verify.astro`, `src/islands/JoinBlock.astro` and `src/islands/join-block.ts` (new; `SignupForm.*` removed), `src/server/dsr/*.ts`, `src/server/e1-11/verify.ts` (the copied "thin verification" path, named after a Valstara ticket: folded into `src/server/verification/` or removed, CI-223), `test/e1-11.test.ts` and `test/e1-11-rendered-page.test.mjs` (moved or removed with it), migration (new), `src/copy/signup.ts` → `src/copy/join.ts`.
**Build:** a member is verified when `steam_id64` is set and the e-mail is verified; every consumer uses one `isVerifiedMember` predicate in the database layer. An e-mail verified by another SteamID64 is refused with the same response as an accepted one (no enumeration) and flagged for fraud review.
**Security:** Turnstile first, then session and CSRF; no response reveals whether an e-mail exists; tokens hashed.
**Acceptance criteria:**
- Sign-in → e-mail → verify makes a verified member; nothing counts the member before verification (I1 tests updated).
- A second SteamID64 cannot verify an e-mail already verified by another (concurrency test against the database).
- The JoinBlock works without JavaScript for the Steam button and the e-mail form (server-rendered fallbacks).
**Tests:** `test/signup.test.ts` (rewritten), `test/verification-completion.test.ts` (updated), `test/duplicate-identity.test.ts` (updated), `test/join-block.test.mjs` (new).
**Docs:** [`../modules/identity.md`](../modules/identity.md), [`../api/README.md`](../api/README.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-03 — Steam persona, avatar and the non-limited account check
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `steam.profile` (new, default off) · **Area:** identity
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E4-01 · **Blocked by:** OQ-21
**References:** [BG §7.4] · main OQ-21 · `docs/verification/VF-02-steam-profile-and-limited-accounts.md` · CI-011, CI-194
**Goal:** the site shows the member's Steam persona and avatar and knows whether the account is limited, using Velskins' own key only.
**Scope in:** `SteamProfileProvider` in `src/server/steam/`; fetch at sign-in and at most once per `steam.profileRefreshHours`; persona, avatar URL (proxied and cached on the origin, never hot-linked from a page view), limited flag; storage on `subscriber`.
**Scope out:** using the limited flag for entries (E4-07).
**Files:** `src/server/steam/profile.ts`, `src/server/db/subscriber.ts`, migration, `src/pages/images/avatar/[id].ts` (new), `src/layouts/BaseLayout.astro` (signed-in header).
**Build:** per the answer to OQ-21.
**Security:** key from the environment, never logged; responses validated with Zod; failures fail open for display and closed for eligibility.
**Acceptance criteria:**
- Per the answer; a Steam outage never blocks sign-in.
**Tests:** `test/steam-profile.test.ts` (new).
**Docs:** [`../modules/identity.md`](../modules/identity.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-04 — Referral codes in the main platform's format
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `referral.enabled` · **Area:** referrals
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** human
**Depends on:** E2-03 · **Blocked by:** —
**References:** [`../sources/main-platform/referrals-partners-campaigns.md`](../sources/main-platform/referrals-partners-campaigns.md) §1, §2.1 · [ADR-005](../architecture/adr/005-referral-code-format.md) · CI-020, CI-070, CI-172
**Goal:** every referral code is valid in the main platform's import.
**Scope in:** generated codes: 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`; chosen partner codes: `^[A-HJ-NP-Z2-9]{6,16}$`, case-insensitive, stored upper-case; blocklist `config/partner-code-blocklist.json` extended for the new alphabet; migration that rewrites any existing code outside the format (none expected in a Velskins database) and a check constraint.
**Scope out:** attribution (E4-05).
**Files:** `src/server/referral/code-registry.ts`, `src/server/referral/partner-code.ts`, `src/server/db/referral-code.ts`, `config/partner-code-blocklist.json`, migration.
**Build:** per ADR-005.
**Security:** codes are not guessable sequences (CSPRNG).
**Acceptance criteria:**
- Every generated code matches the main contract's regex (property test, fixed seed, 10,000 runs).
- A check constraint rejects a code outside the format.
**Tests:** `test/referral-code.test.ts` (rewritten, with the seeded property test).
**Docs:** [`../modules/referral.md`](../modules/referral.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-05 — Attribution by SteamID64: first touch, immutable
**Model:** Opus 5.5 — High · **Priority:** Highest · **Flag:** `referral.enabled` · **Area:** referrals
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** todo · **Effort:** L · **Review:** human
**Depends on:** E4-02, E4-04 · **Blocked by:** —
**References:** [TD §15] · [BP §8.4] · [`../sources/main-platform/referrals-partners-campaigns.md`](../sources/main-platform/referrals-partners-campaigns.md) §2 · CI-014, CI-021 – CI-025, CI-030, CI-173
**Goal:** a referred friend is attributed once, to the first code they arrived with, by their SteamID64, and counts when they become a verified member.
**Scope in:** `/r/{CODE}` and typed codes carried in signed state through OpenID; the edge keyed by the referred member's SteamID64 (unique), written once at first sign-in; self-referral rejected by SteamID64; `attributed` → `confirmed` when the friend becomes a verified member; counts derived from edges; attribution-health monitor kept.
**Scope out:** the leaderboard (E4-12); entries (E4-07); the export (E6-02).
**Files:** `src/server/referral/capture.ts`, `service.ts`, `status.ts`, `attribution-health.ts`, `src/server/db/referral.ts`, `src/pages/r/[code].ts`, migration.
**Build:** first touch wins: a later code never changes an edge; a code arriving after the friend already has a session is ignored and logged without personal data.
**Security:** signed state with expiry; no client-side attribution; no cookie for attribution.
**Acceptance criteria:**
- Two concurrent first sign-ins with different codes for one SteamID64 produce exactly one edge (real-database concurrency test).
- A self-referral by SteamID64 produces no edge.
- An edge confirms only when the friend is a verified member.
**Tests:** `test/referral-attribution.test.ts` (rewritten) · `test/referral-concurrency.test.ts` (new).
**Docs:** [`../modules/referral.md`](../modules/referral.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-06 — The partner program: kinds, application, approval and dashboard
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `partners.enabled` · **Area:** partners
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** blocked · **Effort:** L · **Review:** human
**Depends on:** E2-04, E4-04, E4-01 · **Blocked by:** PL-OQ-17
**References:** [BP §8.4, §8.5] · [BG §5.1, §8] · [ADR-006](../architecture/adr/006-partner-kinds.md) · CI-060, CI-062 – CI-065, CI-071 – CI-074, CI-175
**Goal:** creators, communities and vendors apply, are approved, and get a code and a dashboard; their terms say 20 % of the seller fee for life, non-gambling only.
**Scope in:** kinds `creator`, `community`, `vendor`; the application form and fields per the answer; Steam sign-in requirement per the answer; non-gambling attestation; admin lifecycle kept with the new kinds; dashboard with link, code, completed referrals and status; commission terms from `partners.commissionBps`; partner e-mail templates' content (welcome, review) rebranded; seed script.
**Scope out:** the public section and pages' design (E5-10, E5-15); digest and announcement e-mails (E7-05); the export (E6-02).
**Files:** `src/server/partner/*.ts`, `src/server/db/partner*.ts`, `src/pages/partners/apply.astro`, `src/pages/partners/dashboard.astro`, `src/pages/api/admin/partners/**`, `src/copy/partners.ts`, `src/copy/partner-dashboard.ts`, `src/content/partner-countries.json` (per the answer), `scripts/seed-partner-programme.ts`, migration.
**Build:** per the answer (Founder decisions block).
**Security:** application data minimised to the answer's fields; dashboard by session; retention of rejected applications per the existing purge.
**Acceptance criteria:**
- Per the answer; no discount, tier or ambassador wording; commission stated from the setting.
**Tests:** partner tests rewritten for the new kinds; named when the answer is recorded.
**Docs:** [`../modules/partner.md`](../modules/partner.md), [`../data/model.md`](../data/model.md), [`../api/README.md`](../api/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-07 — Giveaway 1 entries: joining, referred friends and the cap
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `giveaway.open` · **Area:** giveaway
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E4-05, E4-03 · **Blocked by:** PL-OQ-13; OQ-21 (via E4-03)
**References:** [BP §8.4] · [BG §4.5, §7.4] · [ADR-008](../architecture/adr/008-giveaway-1-entries.md) · CI-045, CI-046, CI-048, CI-052, CI-087, CI-114, CI-178
**Goal:** verified members with non-limited Steam accounts accrue Giveaway 1 entries exactly as BP §8.4 says.
**Scope in:** 1 entry for joining; 1 per referred friend who becomes a verified member, at most `campaign.giveaway1.entries.referralMax` (3); total capped at `campaign.giveaway1.entries.cap` (10); stamping rules version and hash; Valstara rules content removed; eligibility per PL-OQ-13 and the limited flag; entry receipt e-mail content.
**Scope out:** X and Discord entries (E4-08); the draw (E4-09); the section design (E5-07).
**Files:** `src/server/giveaway/accrue.ts`, `eligibility.ts`, `member-entry.ts`, `rules.ts`, `rules-catalog.ts`, `src/content/giveaway-rules/` (Valstara files removed), `src/server/db/giveaway-entry.ts`, migration, `src/copy/giveaway-rules.ts`.
**Build:** per ADR-008 and the answers.
**Security:** accrual idempotent per (member, kind, source); no double credit under concurrency.
**Acceptance criteria:**
- Entries per kind and cap as above (table test); no entry for an unverified or limited account; a concurrent double accrual credits once.
**Tests:** `test/giveaway-accrual.test.ts` (rewritten) · seeded property test: for any referral graph, entries never exceed the cap (fixed seed, 1,000 runs).
**Docs:** [`../modules/giveaway.md`](../modules/giveaway.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-08 — Giveaway 1 entries for sharing on X and joining Discord
**Model:** Opus 5.5 — Medium · **Priority:** Medium · **Flag:** `giveaway.social_entries` (new, default off) · **Area:** giveaway
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E4-07 · **Blocked by:** PL-OQ-05; via E4-07
**References:** [BP §8.4] · [BG §7.4] · CI-047, CI-195
**Goal:** the X-share and Discord-join entries, verified the way the founder decides.
**Scope in:** per the answer (recommended: the member submits the post URL and Discord name; an admin confirms; the entry accrues on confirmation).
**Scope out:** Instagram, TikTok, YouTube entries (never, BG §7.4).
**Files:** `src/server/giveaway/social-entry.ts` (new), `src/pages/api/me/giveaway.ts`, admin route (new), migration.
**Build:** per the answer.
**Security:** submitted URLs validated (host allowlist `x.com`, `twitter.com`), never fetched from a page view.
**Acceptance criteria:**
- Per the answer; the cap still holds.
**Tests:** named when the answer is recorded.
**Docs:** [`../modules/giveaway.md`](../modules/giveaway.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-09 — Giveaway 1 rules, draw and winner
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `giveaway.open` · **Area:** giveaway
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** blocked · **Effort:** L · **Review:** human
**Depends on:** E4-07 · **Blocked by:** PL-OQ-06, OQ-18; via E4-07
**References:** [BP §8.4] · [BG §4.5, §7.4] · main OQ-03, OQ-42 · CI-044, CI-049 – CI-051, CI-053, CI-087, CI-099
**Goal:** the published rules, the audited draw and the winner process for Giveaway 1.
**Scope in:** rules content from the founder (P-09) as a new rules version; draw reusing the drand procedure; activity check per OQ-18; top-twenty review kept; winner verification, 37-day hold and announcement per the answers; prize as a skin (store-credit catalogue removed); winner e-mail content; draw proof page.
**Scope out:** fulfilment mechanics on the main platform.
**Files:** `src/server/giveaway/{draw.ts,draw-worker.ts,award.ts,award-presentation.ts,beacon.ts,reconcile.ts}`, `src/content/giveaway-award-catalog.json` (removed), `src/pages/giveaway/award.astro`, `src/pages/api/admin/draw.ts`, `src/copy/giveaway-award.ts`.
**Build:** per the answers.
**Security:** draw reproducibility; no code path sets `disqualified` without a human actor.
**Acceptance criteria:**
- A draw reproduces from its recorded seed and snapshot hash (I10); per the answers otherwise.
**Tests:** `test/giveaway-draw.test.ts` (updated); named when the answers are recorded.
**Founder decisions (2026-12-17):**
1. **E4-09 owns `giveawayPublishedStart`, the Valstara entry-period date in `src/server/config.ts`.** `new Date('2026-10-01T00:00:00.000Z')` is the start of Valstara's published giveaway. `getGiveawayEntryPeriodStart` uses it, and so does every caller of that function: `draw.ts` and `reconcile.ts` in this entry's Files, and `src/server/flags/service.ts`. E4-09 removes the constant and its date. The entry-period start then comes from the rules version that this entry's recorded answers set (PL-OQ-06). The tests that assert the Valstara date (`test/config.test.ts`) are named under this entry's Tests line with those answers. This picks no date and answers no question. `src/server/config.ts` joins the ticket's Files *(decided by the tech lead: settled by `AGENTS.md` §2 rules 4 and 5, E1-05 item 1 and E10-05's Scope out)*.
**Docs:** [`../modules/giveaway.md`](../modules/giveaway.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-10 — One launch date and the countdown
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** content
**Milestone:** 4 Content and flows · **Lane:** B · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E1-05 · **Blocked by:** — (PL-OQ-03 only fills the setting)
**References:** [BP §1, §13] · [BG §4.2] · [ADR-003](../architecture/adr/003-one-launch-date-countdown.md) · mock-up 01 · CI-036 – CI-038
**Goal:** the site names one launch, "July 2027", and counts down to `launch.at` when it is set.
**Scope in:** remove every second date that remains after E2-03, which owns the two-date launch lines in `src/copy/landing.ts`; in that file E4-10 adds only its countdown keys *(decided by the tech lead: settled by E2-03's Scope in and this entry's Files)*; the `Countdown` island (server-rendered values, one-second updates, no live region, static text alternative, hidden when `launch.at` is empty, "Velskins is live" after it); clock injected.
**Scope out:** placing it in the hero (E5-02).
**Files:** `src/islands/Countdown.astro`, `src/islands/countdown.ts` (new), `src/server/settings/` (accessor), `src/copy/landing.ts` (countdown keys).
**Build:** per ADR-003.
**Security:** —
**Acceptance criteria:**
- With `launch.at` empty no countdown renders; with a value the server HTML shows the right remaining time for an injected clock; after the time the live state shows.
- No copy names a date other than July 2027 or `launch.at`.
**Tests:** `test/countdown.test.mjs` (new).
**Docs:** [`../design/design-spec.md`](../design/design-spec.md) §4.2.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-11 — The comparison engine: net payout by marketplace and price
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `comparison.enabled` (new, default off) · **Area:** comparison
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E1-05 · **Blocked by:** — (PL-OQ-10 only supplies data; OQ-04, OQ-13 and OQ-49 non-blocking)
**References:** founder note · [BP §2.3, §5, §8.6] · [BG §1.3, §4.4, §7.5] · [ADR-011](../architecture/adr/011-comparison-data.md) · CI-142
**Goal:** exact, dated, sourced net-payout figures for Velskins and one competitor at a chosen price.
**Scope in:** `config/comparison.json` schema (marketplaces, display name, seller-fee tiers by price band, withdrawal or cash-out cost, conversion cost, `checkedOn`, `sourceUrl`, `sourceLabel`); validation at boot; engine computing list price → fee → net → withdrawal → lands in bank, in bigint minor units with the rounding modes in `comparison.rounding` (main OQ-13; default its recommendation: seller fee half-up, withdrawal fee floor); Velskins figures from `fees.*`; staleness rule `comparison.maxAgeDays`; `GET /api/comparison?price=&competitor=` (Zod, cached, no personal data) or pre-rendered presets — the ticket chooses and records which; a fixture data file for tests only.
**Scope out:** the section (E5-06); real competitor figures (founder, P-06).
**Files:** `src/server/comparison/` (new module with `AGENTS.md`), `config/comparison.json` (empty list), `test/fixtures/comparison.json`, `src/pages/api/comparison.ts` (if chosen).
**Build:** per ADR-011; no figure is typed into code.
**Security:** the API is read-only and validated; the source URL is never fetched by the server.
**Acceptance criteria:**
- For the fixture data, each preset and a free price produce the exact expected minor-unit figures (table test); tier boundaries are inclusive as the data file says.
- A marketplace with `checkedOn` older than `comparison.maxAgeDays` is excluded.
- With the flag off or no data, the engine returns Velskins only.
**Tests:** `test/comparison-engine.test.ts` (new) · seeded property test: net ≤ list price and never negative for any price in range (fixed seed, 1,000 runs).
**Docs:** [`../modules/comparison.md`](../modules/comparison.md), [`../config/settings-registry.md`](../config/settings-registry.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E4-12 — Giveaway 2 and referral competition data, and the pre-launch leaderboard
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `leaderboard.public` · **Area:** campaigns
**Milestone:** 4 Content and flows · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E4-05 · **Blocked by:** PL-OQ-07, PL-OQ-08, OQ-15, OQ-19 (OQ-06, OQ-20 text only)
**References:** [BP §8.4] · [TD §15] · [BG §7.4] · founder note · mock-up 07, 08 · CI-040 – CI-043, CI-176, CI-192
**Goal:** the data the Giveaway 2 and competition sections show, and a leaderboard that ranks what the founder decides.
**Scope in:** settings `campaign.giveaway2.*`, `campaign.competition.*` read and validated; one leaderboard (member and partner snapshots merged) ranking per PL-OQ-07, showing the public name per OQ-19; snapshot job kept; Valstara's leaderboard ranking rules replaced.
**Scope out:** the sections (E5-08, E5-09); the post-launch meter (main platform).
**Files:** `src/server/leaderboard/*.ts`, `src/server/db/leaderboard-snapshot.ts`, `src/server/db/partner-leaderboard.ts`, `src/server/db/ranking.ts`, `src/pages/api/leaderboard.ts`, `src/islands/leaderboard.ts`, migration.
**Build:** per the answers.
**Security:** the public response carries only rank, the chosen public name and the count; no SteamID64.
**Acceptance criteria:**
- Per the answers; only verified members ranked (I1).
**Tests:** `test/leaderboard-integrity.test.ts` (rewritten); named when the answers are recorded.
**Docs:** [`../modules/campaigns.md`](../modules/campaigns.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E5 — Front-end redesign, page by page

**Goal:** every page matches [`../design/design-spec.md`](../design/design-spec.md) and the mock-up's look, with BG's rules and no mock-up sample data. Each ticket removes the Valstara section it replaces, meets the section's responsive and accessibility rules (design spec §3), and adds its section to the axe and privacy suites. *16 tickets; ten are blocked.*

**Exit criteria:** the landing page has the sections of design spec §4 in order; every page uses the shell; axe and privacy gates pass.

### E5-01 — Shell: header, navigation and footer
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E3-04, E3-05, E4-01 · **Blocked by:** —
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.1, §4.14 · mock-up 01, 12 · [BG §2.5, §6.8] · main OQ-47 · CI-136, CI-137, CI-196
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the shell every page uses.
**Scope in:** text wordmark "Velskins" with descriptor (until E3-03); navigation and mobile menu; signed-in/out states; required URL line; footer with links, social icons from settings (hidden until set), Trustpilot link hidden until set, no score; removal of Valstara landing sections that no Velskins section replaces (`steps-section.astro` after E5-04 exists or now if unused; the Seller section is removed by E2-01, D-031).
**Scope out:** section content.
**Files:** `src/layouts/BaseLayout.astro`, `src/copy/layout.ts`, `src/components/brand-lockup.astro`, `src/components/landing/*` (removals).
**Build:** per the design spec.
**Security:** no third-party request (social icons are local SVG).
**Acceptance criteria:**
- Header and footer match the design spec at the three breakpoints (screenshots in the PR); keyboard-only navigation works, menu traps focus and closes on Escape; axe passes.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/layout-shell.test.mjs` (new) · `test/a11y-*.test.mjs` (updated).
**Docs:** [`../design/design-spec.md`](../design/design-spec.md) (implemented marks).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-02 — Hero: launch line, countdown, calls to action and the "What you keep" card
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E5-01, E4-10, E4-11, E4-02 · **Blocked by:** — (PL-OQ-19 image optional)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.2 · mock-up 01 · [BG §9.2, §2.5, §6.8] · [BP §5] · CI-138, CI-208
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the hero as specified.
**Scope in:** eyebrow pills, h1 and subline from BG §9.2, countdown, Join and Sign-in buttons, required phrases, receipt card computed by the comparison engine at `comparison.defaultPriceMinor`, item render slot (`hero.imagePath`).
**Scope out:** —
**Files:** `src/components/landing/hero.astro` (new), `src/components/landing/keep-card.astro` (new), `src/pages/index.astro`, `src/copy/landing.ts`.
**Build:** per the design spec; the receipt figures come only from the engine.
**Security:** —
**Acceptance criteria:**
- Figures equal the engine's for the default price; the mock-up's €500 figures appear nowhere; with `launch.at` empty no countdown; with `hero.imagePath` empty no image is requested.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-hero.test.mjs` (new).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-03 — Trust strip
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E5-01 · **Blocked by:** PL-OQ-12 (a)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.3 · mock-up 02 · [BG §4.4] · CI-139
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the three trust statements.
**Scope in:** the strip with the wording the answer fixes.
**Scope out:** —
**Files:** `src/components/landing/trust-strip.astro` (new), `src/copy/landing.ts`, `src/pages/index.astro`.
**Build:** per the design spec and the answer.
**Security:** —
**Acceptance criteria:**
- The strip renders the answered wording; the forbidden-word scan passes on the built page.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (new, shared by E5 section tickets).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-04 — How joining works
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** M · **Review:** standard
**Depends on:** E5-01, E4-02 · **Blocked by:** PL-OQ-12 (e, h)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.4 · mock-up 03 · [BP §8.4] · CI-140
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the three steps and the JoinBlock in its section.
**Scope in:** steps, badges, the JoinBlock in the order the answer fixes; removal of `steps-section.astro` if still present.
**Scope out:** the JoinBlock's behaviour (E4-02).
**Files:** `src/components/landing/how-joining.astro` (new), `src/components/landing/steps.astro` (new), `src/copy/landing.ts`.
**Build:** per the design spec and the answer.
**Security:** —
**Acceptance criteria:**
- Signed-out, signed-in-no-e-mail, sent and verified states render as specified.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-05 — Built for traders who sell
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E5-01 · **Blocked by:** PL-OQ-12 (a, b, f)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.5 · mock-up 04 · [BP §4.2, §4.7, §5, §6.2] · CI-141
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the six cards with sourced claims.
**Scope in:** cards and chips per the answer; source comments on every claim.
**Scope out:** —
**Files:** `src/components/landing/traders.astro` (new), `src/copy/landing.ts`.
**Build:** per the design spec and the answer.
**Security:** —
**Acceptance criteria:**
- Every card's claim has a source comment; teal appears only on the verified chip.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-06 — Comparison section
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `comparison.enabled` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E5-01, E4-11 · **Blocked by:** — (PL-OQ-10 only supplies data)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.6 · founder note · mock-up 05 · [BG §7.5] · CI-143
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the compact two-panel comparison.
**Scope in:** price presets and field, Velskins panel, competitor select, difference line, source and date line, footnote, no-JavaScript form fallback, `Comparison` island.
**Scope out:** data.
**Files:** `src/components/landing/comparison.astro`, `src/islands/Comparison.astro`, `src/islands/comparison.ts` (new), `src/copy/landing.ts`.
**Build:** per the design spec.
**Security:** the source link opens only on click; nothing is fetched from a competitor.
**Acceptance criteria:**
- With fixture data the panels show the engine's figures for each preset and a typed price; switching competitor swaps only the right panel; with the flag off only Velskins shows; keyboard operable.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-comparison.test.mjs` (new).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-07 — Giveaway 1 section
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `giveaway.open` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** M · **Review:** standard
**Depends on:** E5-01, E4-07 · **Blocked by:** PL-OQ-12 (c, h), OQ-15; via E4-07
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.7 · mock-up 06 · founder note · [BG §4.5, §6.5] · CI-144
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the Giveaway 1 prize and entries, clearly a draw.
**Scope in:** prize card, entries checklist (also on `/me`), states, rules link.
**Scope out:** —
**Files:** `src/components/landing/giveaway-1.astro`, `src/components/landing/prize-card.astro`, `src/components/landing/entries.astro` (new), `src/pages/me.astro`, `src/copy/giveaway.ts`.
**Build:** per the design spec and the answers.
**Security:** entries shown only to their member.
**Acceptance criteria:**
- Each state renders as specified; no mock-up sample data; values from settings only.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-08 — Referral program and Giveaway 2 section
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `referral.enabled` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** M · **Review:** standard
**Depends on:** E5-01, E4-05, E4-12 · **Blocked by:** PL-OQ-12 (b, d, g), OQ-14, OQ-15; via E4-12
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.8 · mock-up 07 · founder note · [BP §8.4] · main OQ-17 · CI-145
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the member's referral link and the Giveaway 2 announcement.
**Scope in:** referral card states, `CopyLink` island, Giveaway 2 card with image and rules, "meter starts at launch".
**Scope out:** the meter (main platform).
**Files:** `src/components/landing/referrals.astro`, `src/islands/CopyLink.astro`, `src/islands/copy-link.ts` (new), `src/copy/landing.ts`.
**Build:** per the design spec and the answers.
**Security:** the link shown only to its member.
**Acceptance criteria:**
- States render as specified; no commission wording for regular users unless OQ-14 says so.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-09 — Referral competition: prize ladder and leaderboard
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `leaderboard.public` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** M · **Review:** standard
**Depends on:** E5-01, E4-12 · **Blocked by:** PL-OQ-07, PL-OQ-08, OQ-19, OQ-15; via E4-12
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.9 · mock-up 08 · founder note · [BP §8.4] · CI-146
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** a competition section nobody confuses with Giveaway 1, with the full top-10 ladder and the leaderboard beside the first prize.
**Scope in:** ladder from settings, the "joining does not enter you" line, leaderboard table (`Leaderboard` island kept), `/leaderboard` page.
**Scope out:** —
**Files:** `src/components/landing/competition.astro` (new), `src/islands/Leaderboard.astro`, `src/pages/leaderboard.astro`, `src/layouts/leaderboard-paused.astro`, `src/copy/leaderboard.ts`.
**Build:** per the design spec and the answers.
**Security:** public response per E4-12.
**Acceptance criteria:**
- All configured places render; the distinction line is always present; empty and error states as specified.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended) · `test/leaderboard-page.test.mjs` (updated).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-10 — Partner program section
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** `partners.enabled` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E5-01, E4-06 · **Blocked by:** OQ-24; PL-OQ-17 (via E4-06)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.10 · mock-up 09 · [BP §8.5] · [BG §5.1, §8] · CI-147
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the two partner cards.
**Scope in:** creator/community and vendor cards with the answered claims.
**Scope out:** —
**Files:** `src/components/landing/partners.astro` (new), `src/copy/landing.ts`.
**Build:** per the design spec and the answers.
**Security:** —
**Acceptance criteria:**
- Commission from `partners.commissionBps`; vendor tool names only if OQ-24 allows.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-11 — How trading works at launch
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E5-01 · **Blocked by:** OQ-07
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.11 · mock-up 10 · [BP §4.2] · [TD §7, §8] · [BG §9.9] · CI-148
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the five steps of a trade, with the release wording OQ-07 fixes.
**Scope in:** step list, example status bars labelled as examples, no date.
**Scope out:** —
**Files:** `src/components/landing/trading.astro` (new), `src/copy/landing.ts`.
**Build:** per the design spec and the answer.
**Security:** —
**Acceptance criteria:**
- Release wording matches the answer; the mock-up's date appears nowhere.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-12 — FAQ
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** C · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E5-01 · **Blocked by:** — (fee figures stated as targets, OQ-04)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.12 · mock-up 11 · [BP §1, §4.2, §4.7, §5, §8.4] · [BG §6.8, §8] · CI-149
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** seven questions with sourced answers.
**Scope in:** `faq-section.astro` rewritten with native `<details>`; answers with source comments; FAQ structured data.
**Scope out:** —
**Files:** `src/components/landing/faq-section.astro`, `src/copy/landing.ts`, `test/helpers/faq-page-data.mjs`.
**Build:** per the design spec.
**Security:** —
**Acceptance criteria:**
- Seven questions as listed; every answer cites its source in a comment; no forbidden word.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-faq.test.mjs` (updated).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-13 — Closing call to action
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E5-01, E4-02 · **Blocked by:** PL-OQ-12 (e)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §4.13 · mock-up 12 · CI-150
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the closing panel with the compact JoinBlock.
**Scope in:** panel, heading, JoinBlock compact form, phrases; removal of `close-section.astro`.
**Scope out:** —
**Files:** `src/components/landing/closing.astro` (new), `src/copy/landing.ts`.
**Build:** per the design spec and the answer.
**Security:** —
**Acceptance criteria:**
- No e-mail field before Steam sign-in (unless the answer keeps the mock-up's order).
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/landing-sections.test.mjs` (extended).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-14 — Member page `/me`
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `member.dashboard` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** human
**Depends on:** E5-01, E4-02, E4-05 · **Blocked by:** —
**References:** [`../design/design-spec.md`](../design/design-spec.md) §5 · CI-030, CI-056, CI-057, CI-059
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the signed-in member's page.
**Scope in:** persona (when E4-03 is done; otherwise "Signed in"), e-mail status and resend, referral link and completed referrals, marketing toggle, leave the waitlist with confirmation, DSR links, sign-out. The entries checklist is added by E5-07.
**Scope out:** entries (E5-07).
**Files:** `src/pages/me.astro`, `src/copy/member-status.ts`, `src/server/referral/status-presentation.ts`.
**Build:** per the design spec.
**Security:** session and CSRF on every write; shows only the member's own data.
**Acceptance criteria:**
- Each action works and is audited; another member's data is never reachable (test with two sessions).
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/member-page.test.mjs` (rewritten).
**Docs:** [`../api/README.md`](../api/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-15 — Partner pages: information, application and dashboard
**Model:** Opus 5.5 — Medium · **Priority:** Medium · **Flag:** `partners.enabled` · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E5-01, E4-06 · **Blocked by:** via E4-06 (PL-OQ-17)
**References:** [`../design/design-spec.md`](../design/design-spec.md) §5 · mock-up 09 · [BP §8.5] · CI-062, CI-063, CI-065
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** `/partners`, `/partners/apply` and `/partners/dashboard` in the Velskins shell.
**Scope in:** the three pages restyled with their states.
**Scope out:** behaviour (E4-06).
**Files:** `src/pages/partners/index.astro`, `src/pages/partners/apply.astro`, `src/pages/partners/dashboard.astro`, `src/copy/partners.ts`, `src/copy/partner-dashboard.ts`.
**Build:** per the design spec.
**Security:** —
**Acceptance criteria:**
- Each page and state renders as specified; axe passes.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/partner-pages.test.mjs` (updated).
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E5-16 — Rules, legal placeholder, error, verify and unsubscribe pages
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** front end
**Milestone:** 5 Front-end redesign · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E5-01 · **Blocked by:** —
**References:** [`../design/design-spec.md`](../design/design-spec.md) §5 · brief rule 8 · [`../legal/compliance.md`](../legal/compliance.md) · CI-112, CI-114, CI-151
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** the remaining pages in the shell; legal pages carry no legal text.
**Scope in:** `/giveaway/rules`, `/giveaway/rules/[rulesVersion]`, `/rules` redirect, `/privacy` and `/terms` as placeholder pages ("This page will be published before the site opens."), removal of `/privacy/storage` and the Valstara legal text, `/dsr`, `/verify`, `/unsubscribe`, 404, 500.
**Scope out:** legal text (founder, PL-OQ-14); rules text (E4-09).
**Files:** `src/pages/giveaway/rules/*.astro`, `src/pages/rules.ts` (new), `src/pages/privacy.astro`, `src/pages/privacy/storage.astro` (removed), `src/pages/terms.astro`, `src/pages/dsr.astro`, `src/pages/verify.astro`, `src/pages/unsubscribe.astro`, `src/pages/404.astro`, `src/pages/500.astro`, `src/layouts/document-page.astro`, `src/layouts/giveaway-rules-page.astro`, `src/copy/document-pages.ts`, `src/copy/legal.ts`, `src/content/` legal files (removed).
**Build:** per the design spec.
**Security:** —
**Acceptance criteria:**
- `/privacy` and `/terms` contain no legal text (a test checks for the placeholder sentence only); every page renders in the shell; axe passes.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/document-pages.test.mjs` (updated).
**Docs:** [`../legal/compliance.md`](../legal/compliance.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E6 — Export contract

**Goal:** at launch, the main platform imports this site's partners and attributions from two JSON Lines files that match its contract exactly. *3 tickets; two are blocked.*

**Exit criteria:** the export passes the main platform's schemas byte for byte; a rehearsal import is documented.

### E6-01 — Contract schemas, validator and fixtures
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** export
**Milestone:** 6 Export contract · **Lane:** A · **Status:** todo · **Effort:** S · **Review:** human
**Depends on:** E1-05 · **Blocked by:** —
**References:** [`../sources/main-platform/referrals-partners-campaigns.md`](../sources/main-platform/referrals-partners-campaigns.md) §2.1 · [`../data/export-contract.md`](../data/export-contract.md) · [ADR-012](../architecture/adr/012-export-contract.md) · CI-106
**Goal:** the main platform's two line schemas, copied exactly, with a validator any export can be checked against.
**Scope in:** `PrelaunchPartnerLine`, `PrelaunchAttributionLine` and `SteamId64Schema` as in the main spec, in `src/server/export/contract.ts`; a CLI `npm run export:validate -- <dir>` that validates every line and reports line numbers; valid and invalid fixture files.
**Scope out:** producing the export (E6-02).
**Files:** `src/server/export/contract.ts`, `src/server/export/validate.ts`, `src/server/export/AGENTS.md` (new module), `scripts/validate-export.ts`, `test/fixtures/export/*`.
**Build:** schemas copied character for character; a header comment names the source file and its SHA-256.
**Security:** fixtures use fake SteamID64s.
**Acceptance criteria:**
- The schemas equal the main spec's (a test compares the source text against the snapshot in `docs/sources/main-platform/`).
- Each invalid fixture fails with the right line number; valid fixtures pass.
**Tests:** `test/export-contract.test.ts` (new).
**Docs:** [`../data/export-contract.md`](../data/export-contract.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E6-02 — The partners and attributions export
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** — · **Area:** export
**Milestone:** 6 Export contract · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E6-01, E4-05, E4-06 · **Blocked by:** PL-OQ-09, OQ-19; PL-OQ-17 (via E4-06)
**References:** [`../data/export-contract.md`](../data/export-contract.md) · [`../change-inventory.md`](../change-inventory.md) §4 · [TD §15] · CI-103, CI-105
**Goal:** `partners.jsonl` and `attributions.jsonl` that the main platform imports without change.
**Scope in:** the export per the answers; deterministic order; byte-identical re-runs; batch-capped reads. The Valstara attribution export (`src/server/db/attribution-export.ts`, `src/server/partner/attribution-export.ts`, `scripts/export-attribution.ts`) is already gone: E2-08 removes it *(decided by the tech lead: settled by E2-08 item 4)*.
**Scope out:** the run procedure (E6-03).
**Files:** `src/server/export/*.ts`, `src/server/db/export.ts` (new), `scripts/export-prelaunch.ts` (new).
**Build:** per the answers.
**Security:** files written with mode 0600 outside the web root; nothing beyond the contract's fields.
**Acceptance criteria:**
- Every line passes the E6-01 validator; two runs on the same data are byte-identical; per the answers otherwise.
**Tests:** `test/export.test.ts` (new); named when the answers are recorded.
**Docs:** [`../data/export-contract.md`](../data/export-contract.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E6-03 — Export run procedure and the freeze at launch
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `signup.enabled`, `referral.enabled` · **Area:** operations
**Milestone:** 6 Export contract · **Lane:** D · **Status:** blocked · **Effort:** S · **Review:** human
**Depends on:** E6-02 · **Blocked by:** PL-OQ-09, PL-OQ-15
**References:** [`../data/export-contract.md`](../data/export-contract.md) · main development plan P11, ticket M6-01 · CI-107
**Goal:** a written, rehearsed procedure that freezes the site, exports, validates and hands the files over.
**Scope in:** the runbook section; a rehearsal on synthetic data; the main platform's import rehearsed by its owner (recorded, not run from here).
**Scope out:** running the main platform's import.
**Files:** `docs/ops/export-runbook.md` (new), `scripts/export-prelaunch.ts` (freeze checks).
**Build:** per the answers.
**Security:** hand-over channel for the files per the founder; no file in the repository.
**Acceptance criteria:**
- The rehearsal record shows counts, validation and hashes.
**Tests:** `test/export-freeze.test.ts` (new).
**Docs:** [`../ops/README.md`](../ops/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E7 — E-mails

**Goal:** every e-mail is Velskins: layout, senders, copy and the set of templates. *5 tickets; one is blocked.*

**Exit criteria:** no Valstara sender, domain or string in any template; suppression and unsubscribe unchanged.

### E7-01 — E-mail layout, senders and suppression, rebranded
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** `email.broadcast` · **Area:** e-mail
**Milestone:** 7 E-mails · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E3-04 · **Blocked by:** — (PL-OQ-16 keeps the adapters; sending stays off)
**References:** [BG §4, §6] · CI-075 – CI-078, CI-083, CI-084, CI-180
**Goal:** the shared layout, sender names and domains are Velskins, from settings.
**Scope in:** `src/server/email/template-layout.ts`, `template-copy.ts`, sender names and domains from `email.transactionalDomain`, `email.broadcastDomain`, `email.fromName`; domain authentication check; seed adapters' names.
**Scope out:** individual templates (E7-02 – E7-05).
**Files:** as listed; `src/copy/email.ts`.
**Build:** inline-safe colours from tokens; no remote images.
**Security:** no tracking pixels; unsubscribe header kept.
**Acceptance criteria:**
- Rendered layout has no Valstara string or colour; sender values come from settings.
**Tests:** `test/email-layout.test.ts` (updated).
**Founder decisions (2026-12-15):**
1. **E7-01 removes the Valstara sending subdomains everywhere when it sources the sender domains from settings.** The hard-coded domain checks in `src/server/config.ts` give way to `email.transactionalDomain` and `email.broadcastDomain`; while either is empty, its sending stays off. Added acceptance criterion: `grep -rniE '(send|mail)[.]valstara[.]com' src infra test scripts .env.example` returns nothing. A rewrite of `test/config.test.ts`'s domain assertions is named in the PR; the transactional and broadcast domains must stay distinct.
**Docs:** [`../modules/email.md`](../modules/email.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E7-02 — Verification, reminder and welcome e-mails
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** e-mail
**Milestone:** 7 E-mails · **Lane:** C · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E7-01, E4-02 · **Blocked by:** —
**References:** [BP §8.4] · [BG §4.2, §6.8] · CI-004, CI-058, CI-079
**Goal:** the three joining e-mails in Velskins voice; the status-link e-mail gone.
**Scope in:** `verification_test`, `verification_reminder`, `welcome` (referral link, how entries work); removal of `status_link` and `milestone_reached` leftovers.
**Scope out:** giveaway e-mails (E4-07, E4-09); partner e-mails (E7-05).
**Files:** `src/server/email/transactional-templates.ts`, `transactional-template-data.ts`, `src/copy/email.ts`.
**Build:** per BG; required phrases where relevant.
**Security:** no personal data beyond the recipient's own.
**Acceptance criteria:**
- Each template renders with fixture data; the forbidden-word scan passes; no removed template remains.
**Tests:** `test/email-templates.test.ts` (updated).
**Docs:** [`../modules/email.md`](../modules/email.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E7-03 — The weekly campaign update
**Model:** Opus 5.5 — Medium · **Priority:** Medium · **Flag:** `email.broadcast`, `email.weekly_note` · **Area:** e-mail
**Milestone:** 7 E-mails · **Lane:** C · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E7-01, E4-10 · **Blocked by:** —
**References:** [BP §8.4] · [BG §3.1] · CI-081, CI-082, CI-191
**Goal:** the weekly update tells members how long until launch, their entries and campaign news.
**Scope in:** weekly template, data (countdown from `launch.at` or "July 2027", referral count; entries once E4-07 is done, hidden before), founder note option.
**Scope out:** —
**Files:** `src/server/email/weekly-*.ts`, `src/content/` weekly notes, `scripts/ci/weekly-notes-check.ts`.
**Build:** per BG.
**Security:** suppression re-check kept.
**Acceptance criteria:**
- Renders with and without `launch.at`; never states a second date.
**Tests:** `test/weekly-campaign.test.ts` (updated).
**Docs:** [`../modules/email.md`](../modules/email.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E7-04 — The launch announcement e-mail
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** `email.launch_announcement` (new, default off) · **Area:** e-mail
**Milestone:** 7 E-mails · **Lane:** C · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E7-01 · **Blocked by:** —
**References:** [BP §8.4] · CI-085
**Goal:** one broadcast to verified members with marketing consent at launch.
**Scope in:** template, audience query (verified, consent, not suppressed), batch-capped send command behind the flag.
**Scope out:** deciding when to send (founder).
**Files:** `src/server/email/launch-announcement.ts` (new), `scripts/send-launch-announcement.ts` (new).
**Build:** one e-mail per member (business key).
**Security:** send needs an explicit command and the flag on.
**Acceptance criteria:**
- Audience excludes unverified, unconsented and suppressed members; a re-run sends nothing twice.
**Tests:** `test/launch-announcement.test.ts` (new).
**Docs:** [`../modules/email.md`](../modules/email.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E7-05 — Partner digest and announcement e-mails
**Model:** Opus 5.5 — Low · **Priority:** Low · **Flag:** `partners.digest`, `partners.announcements` · **Area:** e-mail
**Milestone:** 7 E-mails · **Lane:** C · **Status:** blocked · **Effort:** S · **Review:** standard
**Depends on:** E7-01, E4-06 · **Blocked by:** via E4-06 (PL-OQ-17)
**References:** [BP §8.4] · CI-068, CI-069
**Goal:** the partner e-mails in Velskins voice for the new kinds.
**Scope in:** digest and announcement templates and content folder.
**Scope out:** —
**Files:** `src/server/partner/digest*.ts`, `src/server/partner/announcement*.ts`, `src/content/partner-announcements/`, `scripts/ci/partner-announcements-*`.
**Build:** per BG.
**Security:** —
**Acceptance criteria:**
- Templates render for each kind; no Valstara string.
**Tests:** `test/partner-digest.test.ts` (updated).
**Docs:** [`../modules/email.md`](../modules/email.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E8 — Admin

**Goal:** the operator can find members by SteamID64, review referrals and fraud flags, and run the giveaway checks. *3 tickets; two are blocked.*

**Exit criteria:** admin routes and CLI work for Velskins data; every admin write is audited.

### E8-01 — Admin for members, referrals and exports
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** admin
**Milestone:** 8 Admin · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** human
**Depends on:** E4-05 · **Blocked by:** —
**References:** [TD §17] · CI-025, CI-064, CI-094 – CI-096
**Goal:** the admin CLI and routes fit Velskins data.
**Scope in:** member lookup by SteamID64 or e-mail; referral void/unvoid by SteamID64; admin CSV with SteamID64 columns; removal of coupon, price, trust-ledger and hand-off commands.
**Scope out:** partner lifecycle changes (E4-06); fraud signals (E8-02).
**Files:** `src/server/admin/cli.ts`, `src/pages/api/admin/export.csv.ts`, `src/pages/api/admin/referrals/*.ts`, `src/server/db/admin-export.ts`.
**Build:** credential + TOTP kept.
**Security:** every write audited; responses never include tokens.
**Acceptance criteria:**
- Each command and route works against a seeded database; an unauthenticated call is refused with `unauthorized`.
**Tests:** `test/admin-cli.test.ts` (updated).
**Founder decisions (2026-12-17):**
1. **E8-01 renames the admin TOTP header `X-Valstara-TOTP` to `X-Velskins-TOTP` at both ends.** E8-01 touches `src/server/admin/cli.ts`, which sends the header. Plan §4 rule 5 does not allow the old name to stay there, and the server must read the same name. So E8-01 also renames it in `src/server/admin-auth/authenticate.ts`, which reads it, and in `scripts/load/e11-01-run.mjs`, which sends it. In every test that sends the header, only the spelled-out name changes and every assertion stays. Credential and TOTP checking are unchanged. *(decided by the tech lead: settled by CI-094 (admin auth kept, owned by E8-01) and plan §4 rule 5)*
**Docs:** [`../modules/admin.md`](../modules/admin.md), [`../api/README.md`](../api/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E8-02 — Fraud review signals for Steam identities
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** — · **Area:** fraud
**Milestone:** 8 Admin · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E4-05 · **Blocked by:** OQ-33
**References:** [BP §8.4] · [TD §16] · main OQ-33 · CI-090 – CI-093
**Goal:** flags for self-referral rings, linked IP ranges and linked devices as the answer defines.
**Scope in:** signals per the answer; humans decide.
**Scope out:** fingerprinting (permanently out of scope unless the answer says otherwise through an ADR).
**Files:** `src/server/fraud/*.ts`, `src/server/db/fraud-flag.ts`, `src/server/db/ip-velocity.ts`.
**Build:** per the answer.
**Security:** no full IP stored; no `disqualified` without a human actor.
**Acceptance criteria:**
- Per the answer.
**Tests:** `test/fraud-review.test.ts` (updated).
**Docs:** [`../modules/admin.md`](../modules/admin.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E8-03 — Giveaway 1 entry review and the activity-check import
**Model:** Opus 5.5 — Medium · **Priority:** Medium · **Flag:** — · **Area:** admin
**Milestone:** 8 Admin · **Lane:** A · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** E4-09 · **Blocked by:** OQ-18, PL-OQ-05; via E4-09
**References:** [BP §8.4] · main OQ-18 · CI-053
**Goal:** the operator confirms social entries and imports the main platform's activity data before the draw.
**Scope in:** review queue for X/Discord submissions; import of the activity file the main platform supplies (format per OQ-18), validated with Zod.
**Scope out:** —
**Files:** `src/server/giveaway/activity-import.ts` (new), admin routes.
**Build:** per the answers.
**Security:** the import file never enters the repository.
**Acceptance criteria:**
- Per the answers.
**Tests:** named when the answers are recorded.
**Docs:** [`../modules/giveaway.md`](../modules/giveaway.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E9 — Analytics and SEO

**Goal:** a cookieless funnel that measures BP §11's pre-launch metrics, and search and social metadata for the remaining routes. *2 tickets.*

**Exit criteria:** events registered without personal data; sitemaps list only live routes.

### E9-01 — Funnel analytics for the Velskins joining flow
**Model:** Opus 5.5 — Medium · **Priority:** Medium · **Flag:** — · **Area:** analytics
**Milestone:** 9 Analytics and SEO · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E4-02 · **Blocked by:** —
**References:** [BP §11] · CI-007, CI-097, CI-100 – CI-102, CI-163
**Goal:** the events that answer "how many visitors sign in, give an e-mail, verify, refer".
**Scope in:** event registry: `steam_signin_started`, `steam_signin_completed`, `email_submitted`, `email_verified`, `referral_confirmed`, `giveaway_entered`, `partner_applied`, `comparison_changed`; Valstara events removed; Umami configuration renamed; source report kept.
**Scope out:** —
**Files:** `src/server/analytics/registry.ts`, `funnel.ts`, `service.ts`, `src/layouts/page-view-emitter.astro`.
**Build:** no event property carries personal data (I15).
**Security:** —
**Acceptance criteria:**
- Each event fires once per action; the registry test rejects a personal-data property.
**Tests:** `test/analytics-registry.test.ts` (updated).
**Docs:** [`../modules/platform.md`](../modules/platform.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E9-02 — Titles, sitemaps, social cards and `llms.txt`
**Model:** Opus 5.5 — Low · **Priority:** Medium · **Flag:** — · **Area:** SEO
**Milestone:** 9 Analytics and SEO · **Lane:** C · **Status:** todo · **Effort:** S · **Review:** standard
**Depends on:** E5-01 · **Blocked by:** —
**References:** [BG §2.4, §5.3] · CI-122 – CI-126
**Design skill:** Taste Skill (required) — [design rules](#design-rules-for-every-ui-ticket), [`../engineering/taste-skill.md`](../engineering/taste-skill.md); the design spec, the mock-up screen and the Brand Guidelines win over the skill.
**Goal:** search and social metadata for `velskins.com`.
**Scope in:** titles and descriptions pairing the name with CS2; canonical host from `site.canonicalHost`; sitemap of live routes only; OG cards in the brand, from the build-time card generator in `scripts/ci/seo-build-check.ts`, which places them under `public/images/og/` and which `src/server/seo.ts` links to. The route `src/pages/images/og/[key].png.ts` served only price cards, from `src/server/prices/social-card.ts`, and goes with `src/server/prices/` in E2-01, so E9-02 does not own or re-create it *(decided by the tech lead: settled by E2-01's Scope in, CI-116, CI-117 and CI-124)*; `public/llms.txt`; `robots.txt`.
**Scope out:** —
**Files:** `src/server/seo.ts`, `src/copy/seo.ts`, `src/pages/sitemap.xml.ts`, `public/llms.txt`, `src/pages/robots.txt.ts`, `scripts/ci/seo-build-check.ts` *(decided by the tech lead: settled by this entry's Scope in)*.
**Build:** per BG.
**Security:** —
**Acceptance criteria:**
- The sitemap lists exactly the live public routes; every page has a unique title and description.
- The Taste Skill was loaded and its finish gate run; the report in the PR lists what it improved and every skill rule not applied, with the document and section that overrode it.
**Tests:** `test/seo.test.ts` (titles, descriptions, sitemaps, `robots.txt`, `llms.txt` and the cards' tokens), `test/seo-rendered.test.mjs` (unique metadata and canonicals in the built pages) and `test/social-cards.test.ts` (the card generator), all updated. `test/seo.test.mjs` does not exist *(decided by the tech lead: settled by this entry's Scope in and acceptance criteria and the SEO suites in `test/`)*.
**Docs:** —
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

## Epic E10 — Hardening and go-live

**Goal:** the site that goes live has passed accessibility, privacy, claims, capacity and legacy-brand audits, and goes live by a written runbook. *7 tickets; one is blocked; two are manual.*

**Exit criteria:** GATE-5 GO; the go-live runbook executed; production readiness signed off by the founder.

### E10-01 — Accessibility audit
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** quality
**Milestone:** 10 Hardening and go-live · **Lane:** B · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** every E5 ticket · **Blocked by:** —
**References:** [BG §6.3] · [`../design/design-spec.md`](../design/design-spec.md) §3.5 · CI-152, CI-214
**Goal:** WCAG 2.2 AA on every route, at every breakpoint.
**Scope in:** axe on every route; keyboard walkthrough; screen-reader spot checks of the JoinBlock, countdown, comparison and leaderboard; fixes inside this ticket only where trivial, otherwise findings.
**Scope out:** —
**Files:** `docs/testing/E10-01-accessibility-audit.md` (new), `test/a11y-*.test.mjs`.
**Build:** —
**Security:** —
**Acceptance criteria:**
- Zero axe violations; the audit record lists every manual check and its result.
**Tests:** `test/a11y-*.test.mjs` (all routes).
**Docs:** the audit record.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E10-02 — Privacy and third-party audit
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** quality
**Milestone:** 10 Hardening and go-live · **Lane:** D · **Status:** todo · **Effort:** M · **Review:** human
**Depends on:** every E4 and E5 ticket, E9-01, E9-02 *(decided by the tech lead: settled by this entry's Goal and Scope in (every route, every third-party request), E9-01's page-view emitter and E9-02's new routes, and the register order)* · **Blocked by:** —
**References:** [`../security/threat-model.md`](../security/threat-model.md) · [ADR-002](../architecture/adr/002-member-session.md) · CI-213
**Goal:** prove the site sets one cookie, stores nothing in the browser, and makes no third-party request beyond Turnstile and the user-started Steam redirect.
**Scope in:** crawl of every route; personal-data inventory (Steam data, e-mail, sessions) against retention rules.
**Scope out:** legal assessment.
**Files:** `docs/testing/E10-02-privacy-audit.md` (new), `scripts/ci/privacy-allowlist.json`.
**Build:** —
**Security:** —
**Acceptance criteria:**
- The crawl record shows the one cookie and no unexpected request.
**Tests:** `test/privacy-*.test.mjs`.
**Docs:** the audit record.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E10-03 — Claims and copy audit
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** quality
**Milestone:** 10 Hardening and go-live · **Lane:** C · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** every E5 and E7 ticket, E9-02 *(decided by the tech lead: settled by this entry's Goal (every claim on the site), E9-02's titles, descriptions, social cards and `llms.txt`, and the register order)* · **Blocked by:** —
**References:** [BG §4.4, §7.5] · [BP §8.6] · CI-215
**Goal:** every factual claim on the site and in e-mails has its source, and none is forbidden.
**Scope in:** list every claim with its source comment; check fee targets, comparison dating, campaign wording (BG §4.5).
**Scope out:** —
**Files:** `docs/testing/E10-03-claims-audit.md` (new).
**Build:** —
**Security:** —
**Acceptance criteria:**
- Every claim maps to a source section; findings listed.
**Tests:** `test/forbidden-copy.test.mjs`.
**Docs:** the audit record.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E10-04 — Load and capacity check
**Model:** Opus 5.5 — Medium · **Priority:** Medium · **Flag:** — · **Area:** operations
**Milestone:** 10 Hardening and go-live · **Lane:** D · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** E4-02, E5-02 · **Blocked by:** —
**References:** CI-201, CI-216
**Goal:** know the sign-in and e-mail-step capacity of the production-shaped stack.
**Scope in:** the copied load scripts renamed and pointed at the Steam flow with a stubbed OpenID provider; waiting room kept; results recorded.
**Scope out:** choosing hardware.
**Files:** `scripts/load/*`, `scripts/chaos/*`, `docs/testing/E10-04-load.md` (new).
**Build:** —
**Security:** never runs against Steam.
**Acceptance criteria:**
- The record states throughput, error rate and the waiting room's behaviour.
**Tests:** `test/load-scripts.test.mjs` (updated).
**Docs:** the record.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E10-05 — CI check: no Valstara name, domain, colour or ambassador term
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** — · **Area:** CI
**Milestone:** 10 Hardening and go-live · **Lane:** D · **Status:** todo · **Effort:** M · **Review:** standard
**Depends on:** every earlier ticket · **Blocked by:** —
**References:** brief step 6 · [`../design/design-spec.md`](../design/design-spec.md) §8 · CI-217, CI-224
**Goal:** the repository can never again ship a Valstara leftover or mock-up sample value.
**Scope in:** `scripts/ci/legacy-brand-scan.mjs`: case-insensitive search across code, content, copy, assets (file names and text-like contents), config, CI and infra for `valstara`, `valstara.com` and its subdomains, `subslush`, the Valstara colour values that are not Velskins tokens (`#0d0d1f`, `#171733`, `#e8654a`, `#ff8a66`, `#fdeee9`, `#2e7d57`, `#b7791f`, `#c0392b`, case-insensitive; generic values such as `#ffffff` are not scanned), `Instrument Sans`, `student ambassador`, `ambassador`, `campus`, citations of Valstara work in comments (dotted ticket IDs such as `E11.5-`, and `founder decision` dates before 2026-12-15), and the mock-up's sample values (design spec §8); an explicit allowlist `scripts/ci/legacy-brand-allowlist.json` holding only `docs/**`, `README.md`, `AGENTS.md` (documentation records where the code came from) and the scanner and its own test; the scan also fails while any file remains under `test/fixtures/legacy/` (each such fixture names the earlier ticket that deletes it), and `test/fixtures/legacy/` is not on the allowlist *(decided by the tech lead: settled by E1-02 Founder decisions (2026-12-16) item 1)*; rewriting, in comments only, the Valstara citations still left after the earlier tickets (CI-224: a Valstara `ADR-0NN` number means something else here, so each is replaced by the Velskins ADR or document it now corresponds to, or removed); wired into `npm run check` and `pr.yml`.
**Scope out:** fixing leftovers found other than comment citations (each goes back to the ticket that owns it; this ticket fails until they are fixed).
**Files:** `scripts/ci/legacy-brand-scan.mjs` (new), `scripts/ci/legacy-brand-allowlist.json` (new), `package.json`, `.github/workflows/pr.yml`.
**Build:** as above; the allowlist cannot list code paths (a test enforces it). Comment rewrites change no behaviour (the full suite passes unchanged).
**Security:** —
**Acceptance criteria:**
- Zero matches outside the allowlist on `main`; a fixture with each term fails the scan.
- No comment outside `docs/**` cites a Valstara ADR number, ticket or decision.
- `test/fixtures/legacy/` is empty or absent on `main`. *(decided by the tech lead: settled by E1-02 Founder decisions (2026-12-16) item 1)*
**Tests:** `test/legacy-brand-scan.test.mjs` (new).
**Founder decisions (2026-12-17):**
1. **Every `x-valstara-*` header and `valstara-*` custom element name that E1-01 item 4 left without an owner has one, and the scan sends a leftover back to it.** `X-Valstara-Release` and `X-Valstara-Flag-Generation`: E1-03 (its item 2). `X-Valstara-TOTP`: E8-01 (its item 1). `X-Valstara-Language`: E2-07 (its item 2). `valstara-theme-toggle`: deleted with the theme toggle by E2-08. `valstara-signup-form`: deleted with `SignupForm.*` by E4-02. The tickets that rebuild the files still naming it remove the leftover `:global(valstara-signup-form)` selectors: E5-02 in `src/pages/index.astro`, E5-13 with `close-section.astro`, and E2-01 with the price pages. `valstara-leaderboard`: renamed by E5-09, which owns `src/islands/Leaderboard.astro`. E10-05 renames none of these. *(decided by the tech lead: settled by plan §4 rule 5, this entry's Scope out, and the Scope in and Files of the tickets named)*
2. **The Valstara leftovers that E1-05 items 1 and 6 left without an owner now have one.** The build stamp name `.valstara-build-stamp.json` and the temporary prefixes `valstara-rules-` and `valstara-rules-history-` go to E2-01 (its item 2), and the scan sends any that remain back to it. `giveawayPublishedStart` and its Valstara date go to E4-09 (its item 1). The scan's terms do not match that date, so E4-09 owns it whatever the scan reports. E10-05 changes none of these. *(decided by the tech lead: settled by this entry's Scope out and the entries named)*
**Docs:** [`../engineering/ci-cd.md`](../engineering/ci-cd.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E10-06 — Go-live runbook and cutover
**Model:** Opus 5.5 — Medium · **Priority:** Highest · **Flag:** all · **Area:** operations
**Milestone:** 10 Hardening and go-live · **Lane:** D · **Status:** blocked · **Effort:** M · **Review:** human
**Depends on:** GATE-5 · **Blocked by:** PL-OQ-14, PL-OQ-15
**References:** CI-199, CI-200 · [`../ops/README.md`](../ops/README.md)
**Goal:** the site goes live on `velskins.com` by a written, rehearsed procedure; Mode `manual` (the founder runs it).
**Scope in:** the runbook (host, DNS, Turnstile, sending domains, secrets, flags in order, backups, monitoring, rollback), a rehearsal, then the go-live.
**Scope out:** the launch-day export (E6-03).
**Files:** `docs/ops/runbook.md` (new), `scripts/cutover-check.ts`.
**Build:** per the answers.
**Security:** secrets only on the host; the runbook names where, never what.
**Acceptance criteria:**
- Before the cutover, `docs/open-questions.md` §6 lists no placeholder and `git grep FOUNDER-INPUT` finds nothing.
- The rehearsal record and the go-live record exist.
**Tests:** `test/cutover-check.test.ts` (updated).
**Founder decisions (2026-12-15):**
1. **Go-live needs a lawyer's review of the Turnstile disclosure.** Before go-live, the review outcome replaces the temporary waiver recorded under E1-01 item 8, the tech lead records it in `docs/legal/compliance.md`, and the security gate reads the reviewed outcome; the go-live record cites it. *(founder decision 2026-12-15, PL-OQ-14)*
**Founder decisions (2026-12-16):**
2. **E10-06 adds `docs/ops/runbook.md` back to what the image-closure test reads.** When it writes the runbook, "every production source entry point loads only files the runtime image copies" in `test/production-image-entry-closure.test.mjs` reads the runbook as well as `infra/ENV.md` (E1-02 item 5). The expected entry list changes only if the runbook runs a further `node ./src/…` entry point, and then it gains that entry; no assertion is loosened. *(decided by the tech lead under the founder's standing rule of 2026-12-02)*
**Docs:** [`../ops/README.md`](../ops/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E10-07 — Production readiness sign-off
**Model:** Opus 5.5 — Low · **Priority:** Highest · **Flag:** — · **Area:** operations
**Milestone:** 10 Hardening and go-live · **Lane:** D · **Status:** todo · **Effort:** S · **Review:** human
**Depends on:** E10-06 · **Blocked by:** —
**References:** [`../testing/strategy.md`](../testing/strategy.md)
**Goal:** the founder signs off that the live site is ready to announce; Mode `manual`.
**Scope in:** the checklist (every gate GO, audits closed, settings filled, no registered stand-in left (`docs/open-questions.md` §6), flags as planned, backups restored once, monitoring firing, export rehearsed) and its record.
**Scope out:** —
**Files:** `docs/ops/production-readiness.md` (new).
**Build:** —
**Security:** —
**Acceptance criteria:**
- Every checklist item has evidence; the founder's sign-off is recorded.
**Tests:** None (record).
**Docs:** the record.
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.
