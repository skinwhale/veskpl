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
- A test opens a raw pg Pool only through `testPool` (`test/helpers/pg-pool.ts`), which listens for the pool's errors, so a teardown that terminates its database's backends cannot crash the file. `test/test-pool.test.mjs` fails on any raw Pool in `test/` opened another way, and on any pg Pool in `scripts/` not opened through `testPool` or `createPool` (`src/server/db/pool.ts`), which attaches the same listener. A script may still drive a `pg.Client` of its own.
- A flake is a finding; quarantine needs a ticket.

## Unable to capture screenshot

Chromium can answer a Playwright `page.screenshot` with `Protocol error (Page.captureScreenshot): Unable to capture screenshot`. The error is Chromium's own: the frame it copied for the capture came back empty.

**Handling** (founder decision D-035 Q2, 2026-11-20, from E11.6-11a): the contact-sheet harness (`scripts/design/contact-sheet.mjs`) throws it again as an error that names the state, the width, the theme, the full-page flag and the page's scroll height, with Chromium's error as its `cause` (`test/layout-checks.test.mjs`). A caller may pass a `browserLog` function, whose output the error then carries under `Browser log:`; `test/member-leaderboard-redesign.test.mjs` passes the last 200 lines of its browser container's stderr, which hold Chromium's own stderr because the container puts the wrapper `test/helpers/chromium-stderr-wrapper.sh` in place of the image's Chromium executable and the wrapper copies Chromium's stderr there, since Playwright's `run-server` itself passes no browser log lines, whatever `DEBUG=pw:browser` says (founder decisions D-205 and D-206, 2026-12-26). It is never retried and never skipped. A failed capture fails its test, and, as with any flake, it is a finding.

**Recorded occurrences:**

- 2026-11-19, CI (E11.6-11a): the log named neither the state nor the page size, which led to founder decision D-035 Q2.
- 2026-12-26, the dispatched full run on `main` at `ff93d72` (run 51934697496): `me-signed-out` at 1920px in the light theme, full page, scroll height 1029px, in `test/member-leaderboard-redesign.test.mjs`. The same tree passed in PR run 51933191788. The cause is not established (QA gate 3, run 3, G3-3-B2).
- 2026-12-26, the dispatched full run on `main` at `d1ce249` (run 51943521083): `me-signed-out` at 1280px in the dark theme, full page, scroll height 1027px, in `test/member-leaderboard-redesign.test.mjs`. This was the second consecutive full run on `main` to fail on this state. The state's page height does not change when the viewport grows to the full-page height: measured at every design width in both themes, it stays at the 900px viewport's scroll height. On the development machine, 1,600 full-page captures of the state, 4,800 with the sheet's other two states, and six runs of the suite under full CPU load all succeeded. The cause is not established (QA gate 3, run 3, G3-3-B3).

## Refused 300 connection attempts

A browser suite starts the pinned Playwright container and connects to the port Docker published for it. `publishedPort` (`test/helpers/listen-port.mjs`) waits until that port accepts a connection, checking every 100ms, and after 300 refusals throws `<container>:<port> published on 127.0.0.1:<port> refused 300 connection attempts.` The wait exists because a server inside the container can report that it is listening before Docker's host-side forward is ready (seen 2026-10-24 as `ECONNREFUSED` from a Playwright browser server).

**Handling** (founder decision D-035 Q1, 2026-11-20, from E11.6-11a): the cause of a run that refuses all 300 attempts is not proven. Every per-process container a test or script starts carries its owner in labels, and the next start of any labelled container removes the ones whose owner is gone (`test/helpers/container-owner.mjs`, `test/container-owner.test.mjs`). That is leak hygiene, not the fix for this failure. A refused run fails its test, and, as with any flake, it is a finding.

## The browser container cannot reach the app

The browser container opens the app, or a fixture server, at `host.docker.internal`, so the server listens on `0.0.0.0` on a port `reserveListenPort` (`test/helpers/listen-port.mjs`) chose. The port lies below the kernel's ephemeral range, which any socket a test opens can take at any moment, and is never one of the Fetch standard's blocked ports, which Node's `fetch` refuses outright.

On a WSL host with Docker Desktop, `host.docker.internal` is the Windows host, and WSL relays each WSL listener to Windows localhost. A port that is free in WSL but reserved by Windows (an excluded port range, which Windows re-draws at each boot) or already held by a Windows process cannot be relayed. Measured 2026-11-20: a server on a reserved port was refused from the container, and one on a port a Windows process held reached that process instead and hung. On WSL the reservation therefore also skips every port Windows has reserved or listens on, and fails loudly when it cannot read them (`windowsPortView`, `test/listen-port.test.mjs`).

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

E2-08 retired the storefront checklist, route disposition, stylesheet transfer and legacy attribution export checks with their fixtures (CI-210).
E2-03 retired the storefront access-window and referral coupon-ladder checks with their fixtures (CI-035 and CI-027).
E2-07 retired the translation checks, reviewed translation fixtures and English source-header records (CI-121).
E3-04 retired the English never-use fixture in favour of reconciling the policy against the live copy rules (CI-215).
E4-09 retired the copied giveaway rules, cutover-version and prize-limit fixtures with the Valstara revisions they copied (CI-046, D-255 item 30).
E2-09 removed `test/fixtures/legacy/`: it deleted `signup-error-codes.txt`, which nothing read, and moved the three live inventories to `test/fixtures/`.

The test inputs below replaced copied behaviour from `7b80e2a`. E10-05 requires `test/fixtures/legacy/` to be empty or absent; E2-09 removed it. The three inventories that tests still read, `interface-icons.txt`, `subject-export-inventory.txt` and `privacy-model-inventory.txt`, are live fixtures in `test/fixtures/`: the ticket that changes the icons, the subject export or the personal-data model updates its inventory, and the test fails while a table or field is missing from it.

| Previous input | Test or script | Replacement and owner |
|---|---|---|
| `docs/prerequisites/p8-provider-list.md` | `e11-04-claims-audit.test.mjs` | `provider-showcase-confirmations.txt`, E2-01 (CI-115 to CI-117) |
| `docs/brand/identity-guidelines.md` palette and type names | `tokens.test.mjs` | `palette.txt`, E3-01 (E1-02 item 1), and `docs/brand/tokens.md`, E3-02 (CI-131, retired `brand-typography.txt`) |
| `docs/design/final-ui/project/icons.svg` | `interface-primitives.test.mjs` | `interface-icons.txt`, E3-05 (CI-133, live icon registry) |
| `docs/api/README.md` signup error codes | `signup.test.ts` | Live closed-code table for E4-02's session-authenticated e-mail step; E2-09 deleted the unread `signup-error-codes.txt` |
| `docs/data/model.md` DSR export inventory | `dsr.test.ts` | `subject-export-inventory.txt` |
| `docs/data/model.md` subscriber fields and privacy inventory | `legal-pages.test.mjs` | `privacy-model-inventory.txt`, E5-16 (CI-112, removal of the copied privacy text) |
| `docs/data/model.md` admin CSV payload | `admin-export.test.ts` | [`docs/api/README.md`](../api/README.md#admin-csv), E8-01 (CI-096) |
| `docs/design/redesign-2026-11/` snapshot | `redesign-snapshot.test.mjs` | Named test rewrite. D-010 and CI-222 retire the snapshot checksum test. The shipping-source guard remains. |
| `docs/ops/runbook.md` production flag command | `production-image-entry-closure.test.mjs` | [Production flag command line](../../infra/ENV.md#production-flag-command-line), E1-02 item 5. E10-06 also adds the new runbook to the test's inputs. |
| `docs/features/README.md` copied flag defaults | `flags.test.ts` | Named test rewrite. `flags.test.ts` reads [`docs/features/README.md`](../features/README.md) directly, since E4-08 deleted the transitional code registry once the code matched the target (E1-02 item 6). |
| `docs/architecture/adr/030-founder-legal-review-risk-acceptance.md` | `security-gates.mjs`, `privacy-allowlist.json`, `security-gates.test.mjs` | [Founder-approved Turnstile disclosure](../legal/compliance.md#cloudflare-turnstile-processor-disclosure), E1-01 item 8 as amended. |

Replacement fixture paths in this table are relative to `test/fixtures/`.

The inventory found these additional references in tests and scripts:

- `docs/brand/page-design.md`, `docs/brand/identity-guidelines.md` and `docs/design/final-ui` still appear in comments explaining the prior design. The selector test also uses `docs/brand/page-design.md` as a synthetic changed path.
- `docs/features/price-index.md`, `docs/features/price-index-source-findings.md`, `docs/testing/e11-5-design-qa.md`, `docs/testing/e11-6-price-pages-audit.md`, `docs/testing/e11-7-partner-programme-audit.md` and `docs/testing/e12-05-cloudflare.md` are citations in comments describing test provenance.
- `docs/ops/runbook.md` appears in a template-proof script comment.
- `docs/testing/e11-02-results.json` is an output written by the chaos script. Its first drill holds the signed-in e-mail step at the subscriber's pending-address update, then stops PostgreSQL and checks that the existing member, tokens and mail queue are unchanged. `docs/ci-secret-fixture.md` is planted by the security test in a disposable repository. The selector also plants `docs/brand/tokens.md` in its own disposable repository.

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
