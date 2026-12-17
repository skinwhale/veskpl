# Git and GitHub workflow

Status: authoritative.

## Branch model — trunk-based

`main` is the only long-lived branch. Ticket branches `feat/<ticket ID>-<slug>` from `main`, where the slug is the ticket title in lowercase ASCII words joined by hyphens, cut at a word boundary to at most 50 characters (for example `feat/E4-01-steam-openid-sign-in-and-the-member-session`). QA fix branches `fix/qa-gate-<n>-run-<k>`; gate GO records `docs/qa-gate-<n>-go`; tech-lead documentation changes `docs/tech-lead-<NNN>` (orchestrator).

## Commits

Conventional Commits including the ticket ID: `feat(referral): attribute by SteamID64 [E4-05]`. Plan decisions: `docs(plan): record the <ticket ID> founder decisions [<ticket ID>]`. No `--amend` of pushed commits, no force-push.

## Pull requests

One ticket per PR. Title: `<ticket ID> — <ticket title>`. Body per `AGENTS.md` §8, ending with the agent attribution line the orchestrator adds. Human-review paths (`../security/threat-model.md#5-human-review-paths`) get the `human-review-required` label and need the founder's approving review.

## What never happens to `main`

Direct commits (except the founder's own register and docs fixes), force-push, history rewrite, merging with a red or missing required check.

## Merge policy

Squash merge only (`gh pr merge <number> --squash`), after the founder approves. A docs-only PR runs no checks (`pr.yml` ignores `docs/**`); zero checks counts as green.

## Repository bootstrap

Founder prerequisite P-01: create the GitHub repository, push `main`, enable Actions, allow squash merging only and delete head branches after merge; protect `main` with a branch rule: require a pull request (0 approvals, because the founder's own account opens the pull requests and cannot approve them), block force pushes and deletion. Status checks are not made required: `pr.yml` skips docs-only pull requests (`paths-ignore: docs/**`), so a required check would never report on them and GitHub would block every docs-only merge (gate GO records, register updates, the tech lead's document changes). The orchestrator itself waits for green CI before it merges. The local repository was created on 2026-12-15 with one baseline commit; it has no remote until the founder adds one.

## Deploy triggering — merged is not deployed

`main-image.yml` builds and pushes the image on merge. Deploying is a deliberate founder command (`infra/deploy/deploy.sh`), per the runbook (E10-06).

## The plan is the source of truth

What is built comes from `docs/plan/development-plan.md`; what runs next from `docs/plan/ticket-register.md`.
