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
**Docs:** [`../data/model.md`](../data/model.md), [`../features/README.md`](../features/README.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-03 — Remove early access, the reward ladder, coupons and discounts
**Model:** Opus 5.5 — High · **Priority:** High · **Flag:** `email.referred_welcome_line` (removed) · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** L · **Review:** human
**Depends on:** E1-02 · **Blocked by:** —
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
**Docs:** [`../modules/referral.md`](../modules/referral.md), [`../data/model.md`](../data/model.md).
**Done when:** the shared [Definition of done](../testing/strategy.md#definition-of-done) holds.

### E2-04 — Remove student ambassadors, the partner flyer and the partner kit
**Model:** Opus 5.5 — Medium · **Priority:** High · **Flag:** — · **Area:** removal
**Milestone:** 2 Remove what Velskins does not use · **Lane:** A · **Status:** todo · **Effort:** M · **Review:** human
**Depends on:** E1-02 · **Blocked by:** —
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
**Depends on:** E1-02 · **Blocked by:** —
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
**Scope out:** the attribution export (replaced in E6-02); the cutover runbook (E10-06).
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
**Named test rewrite (founder-authorised 2026-12-16):** `test/e11-07-port-checklist.test.ts`, "the checklist maps every portable Markdown source to one known storefront route and back": deleted with its legacy fixture, because Velskins ports no content to the storefront (ADR-012); the file's other tests stay unchanged.
**Named test rewrite (founder-authorised 2026-12-16):** `test/e11-07-port-checklist.test.ts`, "every source page and API route has a recorded cutover disposition": deleted with its legacy fixture, because the cutover table it checked was part of Valstara's store hand-over (item 2); the file's other tests stay unchanged.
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
**Scope in:** the export per the answers; deterministic order; byte-identical re-runs; batch-capped reads; the Valstara attribution export (`src/server/db/attribution-export.ts`, `src/server/partner/attribution-export.ts`, `scripts/export-attribution.ts`) removed.
**Scope out:** the run procedure (E6-03).
**Files:** `src/server/export/*.ts`, `src/server/db/export.ts` (new), `scripts/export-prelaunch.ts` (new), the removed files.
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
