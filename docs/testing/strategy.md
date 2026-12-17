# Testing strategy

Status: authoritative. The copied test tooling (node:test with tsx, c8 coverage, eight CI shards, Playwright in a pinned container, real PostgreSQL) is kept; the rules below are Velskins'.

## Tiers

Unit (pure logic, injected clock) · module contract (a module through its `index.ts` against a real database) · integration (routes, jobs, the local stack) · rendered pages (built site in Playwright: privacy, accessibility, sections) · CI gates (security, privacy, forbidden copy, legacy brand, literal values, migrations).

## Coverage bars

≥ 80 % of changed lines. ≥ 90 % in `steam`, `session`, `subscriber`, `verification`, `referral`, `giveaway`, `export`, `email`.

## The invariant tests

| # | Invariant | Where |
|---|---|---|
| I1 | No member who is not verified (Steam + e-mail) is counted, ranked, entered, exported or broadcast to | Every consumer |
| I2 | One verified e-mail per member and per normalised address | `subscriber` |
| I3 | One attribution edge per referred SteamID64, first touch, never changed | `referral` |
| I4 | Referral counts recompute idempotently from edges | `referral` |
| I5 | The SteamID64 is never a JS `number` and round-trips unchanged | `steam`, `export` |
| I6 | One e-mail per business key; suppression between queue and dispatch stops the send | `email` |
| I7 | A replayed verification token returns success | `verification` |
| I8 | Entries never exceed the cap and never double-credit | `giveaway` |
| I9 | A draw reproduces from its seed and snapshot hash | `giveaway` |
| I10 | No `disqualified` without a human actor | `fraud` |
| I11 | `UPDATE` and `DELETE` on `audit_log` are rejected | `audit` |
| I12 | Exactly one cookie (the session), no storage identifier, no third-party request except Turnstile, no fingerprinting API | Rendered pages |
| I13 | No public response carries another person's data | Every route |
| I14 | No analytics property carries personal data | Event registry |
| I15 | A full IP is never stored, logged or returned | `fraud`, logging |
| I16 | Every export line passes the main platform's schema; re-runs are byte-identical | `export` |
| I17 | No mock-up sample value and no Valstara term ships | Built site, repository (E10-05) |

**A seeded property-based test is required where, and only where, a ticket's Tests line names one**, with a fixed seed and bounded runs, alongside example cases.

## Rules

- Time-dependent logic injects a clock; never `Date.now()` in a test path.
- Concurrency is tested under real concurrency against a real database.
- Steam is never called from a test: the OpenID and profile providers are replaced by local fakes that speak the protocol recorded in VF-01 and VF-02.
- Fixtures are explicit; generated fixtures are seeded. SteamID64s in fixtures are fake 17-digit strings starting `7656119`, never a real account.
- Top-level test files run serially (shared cluster roles).
- A flake is a finding; quarantine needs a ticket.

## What a reviewer may require

A pre-PR reviewer may raise a blocker on exactly three grounds:

1. **An acceptance criterion on the ticket is not met, or is met but not demonstrated** by a named test or a reproducible command.
2. **A test named on the ticket's Tests line is missing, or would still pass if the behaviour it names broke.**
3. **A standing rule in [`../plan/development-plan.md#4-standing-rules-for-every-ticket`](../plan/development-plan.md#4-standing-rules-for-every-ticket) is violated by this diff** — including rule 21 for UI tickets (Taste report present; the design spec and BG followed).

**Nothing else is a blocker** — not a test style the ticket did not ask for, coverage of untouched code, another ticket's work, a refactor or rename, or rework of something an earlier review on the same ticket passed. Anything real outside those grounds is a non-blocking finding or a plan tension.

## Definition of done

A ticket is done when **all** of the following hold:

1. Every acceptance criterion is met and **demonstrated by a named test or a reproducible command**.
2. Every test on the ticket's **Tests** line exists and passes.
3. `npm run check` (typecheck, lint, format, security scans, build) passes **with zero warnings**, `npm run test:changed` naming the Tests-line files passes, and every CI check is green on the pull request.
4. Coverage bars hold.
5. It follows `AGENTS.md` and the module `AGENTS.md` files it touches.
6. Every input is validated and every error handled with a code from the closed set.
7. There are no secrets in code, tests, fixtures, logs or docs.
8. The change is minimal: no scope creep, no dead code from removed features, no commented-out code, no TODO without a ticket ID.
9. Docs, ADRs and the change inventory are updated in the same PR.
10. **No Valstara name, asset, colour, font, date, string or URL** remains in a file the ticket touched.
11. The ticket's flag has a code-level fail-safe default and its flag-off path is tested. **A UI ticket** (`**Design skill:** Taste Skill (required)`) also has its Taste report in the PR, and its pages follow the design spec and BG ([`../engineering/taste-skill.md`](../engineering/taste-skill.md)).
12. Changes to auth, sessions, referrals, attribution, the export, admin, partner data or any personal data are labelled `human-review-required` and approved by a human.
13. Deviations are reported explicitly — honest incompleteness is acceptable, silent gaps are not.
14. The register row is marked `done` by the pre-push step.

## Baseline

Recorded at the copy (2026-12-15, `../00-valstara-prelaunch-review.md` §2): lint, format, typecheck, security gates and build pass on the copied code; the full-suite result is in that review's §2.2. E1-02 records the baseline again after the Valstara documents are gone, on the renamed stack.

### E1-02 documentation inputs

The test inputs below record copied behaviour from `7b80e2a`. The named owner removes each fixture when it changes or removes that behaviour. E10-05 requires the fixture directory to be empty or absent.

| Previous input | Test or script | Replacement and owner |
|---|---|---|
| `docs/prerequisites/p8-provider-list.md` | `e11-04-claims-audit.test.mjs` | `provider-showcase-confirmations.txt`, E2-01 (CI-115 to CI-117) |
| `docs/translations/<language>/markets.md` | `installed-language-copy.test.mjs` | `reviewed-translations/<language>/markets.txt`, E2-01 (CI-118, price market configuration and copy) |
| `docs/prerequisites/p3b-trust-pages-copy.md` | `trust-pages.test.mjs`, `e11-04-claims-audit.test.mjs` | `trust-pages-approved-copy.txt`, E2-02 (CI-110) |
| `docs/prerequisites/p11-trust-ledger-text.md` | `trust-ledger.test.ts`, `trust-ledger-rendered.test.mjs`, `trust-ledger-fixture-site.mjs` | `trust-ledger-approved-copy.txt`, E2-02 (CI-111) |
| `docs/data/model.md` launch-day handoff groups | `access-window.test.ts` | `storefront-access-windows.txt`, E2-03 (early access) |
| `docs/modules/referral.md` coupon ladder | `e11-04-claims-audit.test.mjs` | `referral-coupon-ladder.txt`, E2-03 (reward ladder) |
| `docs/translations/<language>/{copy,content,email}/` | `installed-language-copy.test.mjs` | The corresponding directories under `reviewed-translations/`, E2-07 (E1-02 items 7–9, CI-121) |
| `docs/translations/<language>/forbidden.md` | `copy-layer.test.mjs`, `installed-language-copy.test.mjs` | `reviewed-translations/<language>/forbidden.txt`, E2-07 (CI-121, reviewed language policy) |
| `docs/translations/<language>/` English source headers | `language-check.ts`, `language-layer.test.mjs` | `translation-source-headers/`, E2-07 (E1-02 item 10), with the owner recorded in the tree's README |
| `docs/brand/tokens.md` storefront reconciliation and `docs/ops/launch-cutover.md` route disposition | `e11-07-port-checklist.test.ts` | `storefront-content-checklist.txt` and `storefront-route-dispositions.txt`, E2-08 (E1-02 items 3–4) |
| `docs/brand/tokens.md` storefront stylesheet transfer | `tokens.test.mjs` | `storefront-stylesheet.txt`, E2-08 (store hand-off removal, CI-210) |
| `docs/brand/identity-guidelines.md` palette and type names | `tokens.test.mjs` | `palette.txt`, E3-01 (E1-02 item 1), and `brand-typography.txt`, E3-02 (CI-131) |
| `docs/brand/copy-rules.md` English never-use table | `copy-layer.test.mjs` | `forbidden-english-copy.txt`, E3-04 (CI-215, forbidden-copy policy replacement) |
| `docs/design/final-ui/project/icons.svg` | `interface-primitives.test.mjs` | `interface-icons.txt`, E3-05 (CI-133, live icon registry) |
| `docs/api/README.md` signup error codes and `docs/data/model.md` DSR export inventory | `signup-route.test.ts`, `dsr.test.ts` | `signup-error-codes.txt` and `subject-export-inventory.txt`, E4-02 (session-authenticated e-mail step and DSR extension) |
| `docs/prerequisites/p4-rules-page-draft.md`, `docs/ops/launch-cutover.md` rules revisions and `docs/architecture/adr/026-global-giveaway-hong-kong-law.md` prize limits | `giveaway-rules.test.ts`, `e11-07-port-checklist.test.ts`, `e11-04-claims-audit.test.mjs` | `giveaway-approved-rules.txt`, `giveaway-cutover-versions.txt`, `giveaway-prize-limits.txt`, E4-07 (copies of the rules content and claims it replaces) |
| `docs/data/model.md` subscriber fields and privacy inventory | `legal-pages.test.mjs` | `privacy-model-inventory.txt`, E5-16 (CI-112, removal of the copied privacy text) |
| `docs/data/attribution-export.md`, `docs/ops/launch-cutover.md` attribution hand-over | `attribution-export.test.ts` | `attribution-export-schema.txt` and `attribution-export-handover.txt`, E6-02 (replacement export) |
| `docs/data/model.md` admin CSV payload | `admin-export.test.ts` | `admin-csv-columns.txt`, E8-01 (CI-096) |
| `docs/design/redesign-2026-11/` snapshot | `redesign-snapshot.test.mjs` | Named test rewrite. D-010 and CI-222 retire the snapshot checksum test. The shipping-source guard remains. |
| `docs/ops/runbook.md` production flag command | `production-image-entry-closure.test.mjs` | [Production flag command line](../../infra/ENV.md#production-flag-command-line), E1-02 item 5. E10-06 also adds the new runbook to the test's inputs. |
| `docs/features/README.md` copied flag defaults | `flags.test.ts` | Named test rewrite. The [transitional code registry](../features/code-registry.md) holds the eighteen defaults until code matches the target (E1-02 item 6). |
| Stale-source diagnostic for `docs/translations/de/copy/layout.md` | `language-layer.test.mjs` | Named test rewrite. The test accepts the source that matches the recorded hash and rejects the changed source with the relocated fixture path (D-013, E1-02 item 11). |
| `docs/architecture/adr/030-founder-legal-review-risk-acceptance.md` | `security-gates.mjs`, `privacy-allowlist.json`, `security-gates.test.mjs` | [Founder-approved Turnstile disclosure](../legal/compliance.md#cloudflare-turnstile-processor-disclosure), E1-01 item 8 as amended. |

Replacement fixture paths in this table are relative to `test/fixtures/legacy/`.

The inventory found these additional references in tests and scripts:

- `docs/brand/page-design.md`, `docs/brand/identity-guidelines.md` and `docs/design/final-ui` still appear in comments explaining the prior design. The selector test also uses `docs/brand/page-design.md` as a synthetic changed path.
- `docs/features/price-index.md`, `docs/features/price-index-source-findings.md`, `docs/testing/e11-5-design-qa.md`, `docs/testing/e11-6-price-pages-audit.md`, `docs/testing/e11-7-partner-programme-audit.md` and `docs/testing/e12-05-cloudflare.md` are citations in comments describing test provenance.
- `docs/features/trust-ledger.md` appears in a Trust Ledger assertion's expected message. `docs/data/attribution-export.md` appears in a test name and a script comment. `docs/ops/runbook.md` appears in a template-proof script comment.
- `docs/testing/e11-02-results.json` is an output written by the chaos script. `docs/ci-secret-fixture.md` is planted by the security test in a disposable repository. The selector also plants `docs/brand/tokens.md` in its own disposable repository.

### E1-02 verification on the renamed stack

The Compose assertions passed on the running `velskins-prelaunch` stack. The documentation-input check passed and rejected a deliberately missing read in a disposable fixture. The translation source check passed with all recorded hashes intact.

The review §2.2 failure groups were rechecked. The repository security and privacy baseline, both `.env.example` content-scan cases, the third-party request rule, and unavailable-Turnstile alerting all passed. The disclosure tests also rejected missing processor signals and withdrawn founder approval.

The tech lead landed the lockfile-only update to `semver@7.8.6` on `main` in `a0b243a`. E1-02 took the fix by merging `origin/main` under D-013 and D-014 (E1-02 item 12). `npm run check` passed in a clean checkout of the merge on Node 22.23.5, including the security gate and app build. The same security gate reproduced advisory 1253088 in the pre-merge checkout with `semver@7.8.5`. The combined PR requires all checks green, including the full suite in CI.

Before D-013, the E1-02 changed-test run selected 275 tests. It reported 269 passes and six failures. The serial follow-up passed all eight selected checks, including the four failures caused by overlapping runs sharing the database role or a build fixture directory. The stale-translation diagnostic and the claims test's dependency audit were the two remaining failures from that run. The 29-test documentation, rules, and design subset also passed.

After D-013, the serial E1-02 run passed 274 of 275 tests. The full-site claims test failed on semver advisory 1253088, owned by the tech lead under D-013. After the merge, `npm run test:changed -- --base bdabfe5 test/docs-references.test.mjs test/turnstile-timeout-route.test.ts test/e11-04-claims-audit.test.mjs` passed all 275 tests on Node 22.23.5 against the running renamed stack. The run included the full-site claims test, the documentation reference guard, the stale-source regression and the review §2.2 rechecks.

The combined-branch selector also exercised E1-01 tests. Its initial backup drill could not interpolate the local Compose settings. The backup drill passed when rerun with the local settings supplied for interpolation. Both E1-01 rename scans still return zero matches. The founder's side-by-side stack check remains a post-merge step.

### Combined PR CI baseline

[Run 49787120493](https://github.com/skinwhale/velskins-prelaunch/actions/runs/49787120493) at `97c0542` reported 2,601 passes, two failures and one skip across 2,604 tests. The separate red-paths job passed the check skipped by the coverage run.

- Shard 3: the production-Compose drill used the 45-second service startup deadline to build the PostgreSQL image as well. The cold pgBackRest build used most of the deadline. The drill now builds that image with its existing five-minute image build budget before starting the services with the existing readiness deadline.
- Shard 6: the committed timing table lacked `test/compose-names.test.mjs` and `test/docs-references.test.mjs`. The table now includes the measured file timings from shard 5 and a targeted local run, respectively.
- Coverage stopped because reports from shards 3 and 6 were missing. The combined PR still needs a green CI run with complete coverage.
