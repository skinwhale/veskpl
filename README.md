# Velskins pre-launch

The Velskins pre-launch site on `velskins.com`: a waitlist joined by Steam sign-in and a verified e-mail, Giveaway 1, the referral program, the Giveaway 2 and referral-competition announcements, the partner program, and the comparison of net payouts. It runs from early 2027 until the marketplace launches in July 2027 (BP §1, §8.4).

**Status (2026-12-15):** this repository is a baseline copy of the Valstara pre-launch site (Valstara commit `688931c8`, see `docs/00-valstara-prelaunch-review.md`, local only). The code still behaves as the Valstara site. The documentation is already Velskins. Every code change is a ticket in [`docs/plan/development-plan.md`](docs/plan/development-plan.md), run in the order of [`docs/plan/ticket-register.md`](docs/plan/ticket-register.md).

## Start here

| Need                                   | Read                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Rules for every agent and contributor  | [`AGENTS.md`](AGENTS.md)                                                                                      |
| Map of the documentation               | [`docs/README.md`](docs/README.md)                                                                            |
| What changes from Valstara, row by row | [`docs/change-inventory.md`](docs/change-inventory.md)                                                        |
| What the site looks like               | [`docs/design/design-spec.md`](docs/design/design-spec.md) and [`docs/design/mockups/`](docs/design/mockups/) |
| What is undecided                      | [`docs/open-questions.md`](docs/open-questions.md)                                                            |
| The founder's source documents         | `docs/sources/` (read only; local only, not in this public repository)                                        |

## Local verification

Node 22.23.5 (`.nvmrc`), Docker. Until ticket E1-01 renames the local stack, **do not start `infra/compose/docker-compose.yml`**: it still uses the Valstara Compose project name, database and ports, and would collide with a Valstara stack on the same machine. E1-01 gives it its own names and ports.

After E1-01:

```sh
docker compose -f infra/compose/docker-compose.yml up -d
npm run check
npm run test:changed -- <the test files your change needs>
```

`npm run check` runs lint, format, typecheck, the security scans and the build. `npm run test:changed` runs the test files you name and the test files your branch adds or changes. The full suite runs in CI on every pull request (`docs/engineering/ci-cd.md#local-checks`).

## Not in this repository

The marketplace itself is the main Velskins platform, a separate repository. This site hands it two files at launch, `partners.jsonl` and `attributions.jsonl` ([`docs/data/export-contract.md`](docs/data/export-contract.md)). Hosting, legal texts and compliance are founder decisions recorded as open questions (PL-OQ-14).
