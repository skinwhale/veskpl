# CI/CD, environments and rollback

Status: authoritative. The copied pipelines are kept and renamed (E1-03); this file states what each does for Velskins.

## PR pipeline (`.github/workflows/pr.yml`)

The Velskins PR checks workflow uses an isolated PostgreSQL service with its
own Velskins test role.

1. Install with a frozen lockfile.
2. Lint · format · typecheck — **zero warnings**.
3. Unit, module-contract and integration tests against a disposable PostgreSQL service, under coverage, split across eight shards (`scripts/ci/shard-plan.mjs`, timings in `scripts/ci/shard-timings.json`). A shard is stopped after 30 minutes: it takes up to about 15, so a longer one holds a hung test, usually the one after the last result in its log.
4. The Astro production build, followed by the forbidden-copy scan of freshly generated `dist/client/**/*.html`.
5. Coverage gate on the merged shard reports (`../testing/strategy.md#coverage-bars`).
6. Security and privacy gates (`scripts/ci/security-gates.mjs`): secrets, dependency allowlist, privacy allowlist (one cookie, no storage, Turnstile only), fingerprinting scan, forbidden copy on approved source paths, literal values, motion; **legacy-brand scan** from E10-05.
7. Migration check (checksums; schema reproducible from migrations).
8. Accessibility pass (axe over the built pages).

**All are mandatory. Never skip, delete or weaken one to get green.** Docs-only changes (`docs/**`) run nothing. A QA gate runs the full suite on `main` with `gh workflow run pr.yml --ref main`.

**An advisory that `main` already fails on is fixed on `main` by the tech lead, never on a ticket's branch.** When `npm run security` fails on an advisory that `origin/main` also fails on, the tech lead lands the dependency fix on `main`, with no allowlist entry. The ticket changes no dependency or override in `package.json`, and does not edit `package-lock.json` or `scripts/ci/dependency-allowlist.json` (`AGENTS.md` §5). It finishes every other check meanwhile, and its PR lists the failure with the advisory IDs and the tech lead as owner. Once the fix is on `origin/main`, it runs `git merge origin/main` (a merge only: never rebased, squashed, amended or force-pushed) and reruns its checks. If `npm run security` then reports any other advisory, it stops and reports. Its PR merges only with every check green. An allowlist entry or any other risk acceptance is the founder's decision *(decided by the tech lead: settled by plan E1-02 item 12, E2-08 item 26 and E4-02 items 84, 86 and 93, and `AGENTS.md` §5 and §7)*.

**A new push cancels the pull request's run that is still going**, since its result no longer counts and the orchestrator starts CI triage on the first failed check. A manually started run (a QA gate) is never cancelled.

**Docker Hub images come through Google's mirror (`mirror.gcr.io`).** Docker Hub refuses anonymous pulls past a per-address limit, and CI runners share addresses, so shards used to fail before any test ran. The shards' PostgreSQL service names `mirror.gcr.io/library/postgres:17-alpine`. Before a shard starts the stack, `scripts/ci/pull-through-mirror.mjs` pulls every Docker Hub image the local and production compose files and the `Dockerfile` run or build from, through the mirror, and tags it with its Docker Hub name. Compose and `docker build` then use the local copy. An image that is already present is not pulled again, so a runner that keeps its images downloads each one once. A failed mirror pull is a warning, and Docker Hub serves that image instead. A digest-pinned base (the production PostgreSQL image) is left to Docker. The mirror serves the same images as Docker Hub, digest for digest (checked 2026-12-17).

## Local checks

| Command | Runs |
|---|---|
| `npm run check` | Lint, format, typecheck, `npm run security`, a fresh build (stamped so tests reuse it), its built HTML forbidden-copy scan, and after E10-05 the legacy-brand scan |
| `npm run test:changed -- <files>` | Exactly the files named (the ticket's Tests line plus any test a finding names) and the test files the branch adds or changes. Nothing else, except `test/ci-sharding.test.mjs` while a test file has no recorded time ([below](#refreshing-the-shard-plan)) |
| `npm run test:changed -- --base <commit> <files>` | As above, but the added or changed test files count from `<commit>` instead of `main`. Fix-and-verify rounds use the commit their findings were raised against (`prompts/04-fix-and-verify.md`), so a round tests its own fixes; implementation and pre-push count from `main` |
| `npm run test:changed -- --wide <files>` | Every test the change reaches (imports, file reads, dependencies, browser suites). Not part of any gate |
| `npm run test:changed -- --wide-within 15 <files>` | The `--wide` selection when its recorded CI time (`scripts/ci/shard-timings.json`) is 15 minutes or less; otherwise the default selection. The pre-push gate (`prompts/07-pre-push-checks.md`) uses it, so a small change is caught locally instead of after a CI run, and a large one is left to CI |
| `npm run test:changed -- --dry-run [--wide] <files>` | Prints the selection and reasons; runs nothing |

**The local gate runs the ticket's own tests; CI runs the full suite on the pull request.** A test outside the Tests line that the change breaks is caught in CI and handled by `05-ci-triage.md`. To reproduce a CI failure, run the failing file (`COVERAGE_SOURCE_MAPS=1 npm test -- <file>`).

Start the local stack with `docker compose -f infra/compose/docker-compose.yml up -d`.
It uses the Velskins project name and ports established in E1-01.

## Refreshing the shard plan

CI splits the suite into eight shards by each test file's recorded time in `scripts/ci/shard-timings.json` (`scripts/ci/shard-plan.mjs`). `test/ci-sharding.test.mjs` fails when a discovered test file has no recorded time, so **a branch that adds a test file adds its time in the same change**. While one is missing, `npm run test:changed` runs that check as well, naming the file, so it fails locally before the push.

- **A new test file:** measure it alone and add the number it prints, in seconds, under the file's path, keeping the keys sorted:
  ```
  npm test -- --test-reporter=./scripts/ci/timing-reporter.mjs --test-reporter-destination=stdout <file>
  ```
  A test file removed by the branch loses its entry too.
- **The whole plan**, when the `coverage` job warns that the shard plan is stale (too many files without a time, or one shard far slower than the mean): download the measured times from the latest green pull-request run and replace the file with them:
  ```
  gh run download <run-id> -n shard-timings -D coverage-timings
  cp coverage-timings/test-timings.json scripts/ci/shard-timings.json
  ```
  Balance never changes which tests run, so a stale plan is a warning, never a failure.

## Main pipeline (`.github/workflows/main-image.yml`)

The Velskins main image workflow builds and pushes
`ghcr.io/<owner>/velskins-prelaunch:<sha>` on qualifying pushes to `main`.
GitHub Actions supplies the owner, which the workflow lowercases for GHCR.
The retention step keeps the newest three versions of the same package.

## Environments

Local (Compose), CI (service containers), production (Compose behind Caddy and Cloudflare on a host per PL-OQ-14). Environment variables: `infra/ENV.md`, `.env.example`.

## Deploy, rollback, backups

`infra/deploy/deploy.sh` records the migration audit and
`infra/deploy/rollback.sh` handles rollback. The deployment also includes
pgBackRest backups and restore drills (`infra/backups/`), systemd timers, the
origin firewall, and the OOM watch. The R2 backup scripts read their account
endpoint and bucket from the environment.

The Cloudflare scripts require `CLOUDFLARE_ZONE_NAME` and `SITE_ORIGIN`. The
live edge check expects `X-Velskins-Release` and `X-Velskins-Flag-Generation`.
E10-06 records the operating procedures in the go-live runbook.

## Secrets

Only in the host's environment or GitHub Actions secrets; names in `infra/ENV.md`; placeholders in `.env.example`; never in the repository.
