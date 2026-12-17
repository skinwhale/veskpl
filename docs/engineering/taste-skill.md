# Taste Skill workflow for UI tickets

Status: authoritative. **Founder decision 2026-12-15:** every UI design ticket of the Velskins pre-launch site is built with the Taste Skill, and the Velskins design stays in charge. The skill makes the work better crafted; it does not choose the design.

## The skill

| Item | Value |
|---|---|
| Skill | `design-taste-frontend` ("tasteskill 2.5.1"), the only skill in the repository |
| Source | [github.com/Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill), MIT licence, folder `skills/taste-skill/` |
| Pinned commit | `952435f63acece7d2fcb4b4d3c1786c1c43603e0` (the head of `main` when this was written) and the `SKILL.md` SHA-256 recorded in `scripts/dev/taste-skill.mjs` |
| Installer | `npm run taste-skill -- install` and `npm run taste-skill -- check` (**E1-06 complete**) |
| Needs | Node 22 or newer, Git, this repository's Playwright Chromium |

Moving the pin is a founder-authorised change: update the commit and hash in the installer, then run `install` and `check` again.

## Which tickets

Every ticket whose plan entry carries the line **`**Design skill:** Taste Skill (required)`**. Today: E3-01, E3-02, E3-03, E3-05, E5-01 to E5-16 and E9-02 (the list is in [plan §4](../plan/development-plan.md#design-rules-for-every-ui-ticket)). Server-only tickets, e-mail templates and audits do not use it.

## Install and check

```sh
npm run taste-skill -- install
npm run taste-skill -- check
```

The installer fetches the pinned commit into `~/.cache/velskins/taste-skill/<commit>`, verifies the commit and the `SKILL.md` hash, and links the skill for Claude Code, `${CODEX_HOME:-~/.codex}`, every extra Codex home and `~/.agents/skills/`. A link that points elsewhere, or a real folder in its place, is reported and left alone.

Under the orchestrator, pass every Codex home it uses (founder setup, `velskins-orchestrator/docs/founder-setup.md`):

```sh
npm run taste-skill -- install --codex-home "$HOME/.codex" --codex-home <path to>/velskins-orchestrator/runtime/codex-home --codex-home <path to>/velskins-orchestrator/runtime/codex-home-2
npm run taste-skill -- check   --codex-home "$HOME/.codex" --codex-home <path to>/velskins-orchestrator/runtime/codex-home --codex-home <path to>/velskins-orchestrator/runtime/codex-home-2
```

`check` verifies the links, checks that each Codex home discovers the skill without a model call, and renders a local fixture with the skill's screenshot script. **A session on a UI ticket that cannot load the skill reports `BLOCKED:` and stops.**

### Upgrade links from the previous cache

Inspect the `skills/design-taste-frontend` entry under `$HOME/.claude`, `${CODEX_HOME:-$HOME/.codex}`, `$HOME/.agents` and each directory passed as `--codex-home`. Set `skill_link` to one entry's full path at a time and run `ls -ld "$skill_link"`. If it is a symlink, run `readlink "$skill_link"` to print its target, even if the target is missing. Interpret a relative target from the directory containing the link.

Confirm that the target is the previous project's checkout at `$HOME/.cache/<previous-project>/taste-skill/<commit>/skills/taste-skill`. For each confirmed old-cache link, run `[ -L "$skill_link" ] && unlink "$skill_link"`. Leave real directories, links into `$HOME/.cache/velskins` and any other or uncertain targets in place.

Rerun `npm run taste-skill -- install` and then `npm run taste-skill -- check` with the same `--codex-home` arguments on both commands.

## Order of authority — binding

When anything conflicts, the higher item wins. The skill never overrides items 1–4.

1. `AGENTS.md`, the standing rules (plan §4) and the privacy rules (one cookie, no third-party request but Turnstile, no fingerprinting).
2. The ticket, the design spec ([`../design/design-spec.md`](../design/design-spec.md)), including the founder's note on the mock-up (§1), and the mock-up screen the ticket names (`../design/mockups/`), as the spec applies it.
3. The Brand Guidelines (`../sources/`), [`../brand/tokens.md`](../brand/tokens.md) and [`../brand/copy-rules.md`](../brand/copy-rules.md).
4. Answered open questions ([`../open-questions.md`](../open-questions.md)). An unanswered one is never settled by the skill.
5. **The Taste Skill**, for everything the items above leave open: spacing rhythm, alignment, visual hierarchy, density, responsive behaviour at every width, focus and interaction states, the quality of the allowed motion, image framing, and its finish checks and "never" list.

## How the skill's house rules apply here

| The skill says | On Velskins |
|---|---|
| Deal the palette and hero layout (`start.mjs`, `deal.mjs`); "never choose by taste" | **Not used.** Colours are the Crimson Ledger tokens; the layout and section order are the mock-up's as the design spec applies them |
| Show real or stand-in photographs; search stand-ins with `photos.mjs` | **Never.** Images come only from settings (PL-OQ-19); an empty image shows the neutral tile from the design spec. No stock or stand-in image ships |
| Write the copy first; coin plausible details marked `data-assumed` | **Never.** Every string comes from the copy layer under `copy-rules.md`; nothing is invented. `copy-lint.mjs` may be run as advice; a finding that conflicts with the copy rules is not applied |
| One section per screen; sections one or two screens tall | Section sizes follow the mock-up and the design spec. The skill's proportions guide spacing inside a section only |
| A hero entrance on load, one or two "dealt moments", hover micro-animations | Allowed only inside design spec §3.4: opacity and transform, 150–250 ms, all off under `prefers-reduced-motion`, nothing on the countdown digits, nothing that moves content or layout. Anything else is left out and recorded |
| Shader effects, scenes and award-site moments on gaming pages | **Not used**: they are not in the design spec and cost performance |
| No caption under an image | Labels the design spec gives an image (for example a prize name) stay |
| Fonts of the skill's choice | Only Schibsted Grotesk, IBM Plex Sans and IBM Plex Mono, self-hosted |
| Its "never" list (fade-in on every section, scroll-jacking, parallax on text …) | **Applies in full** |
| Finish gate (`gate.mjs`) | **Runs on every UI ticket.** Each open item is either fixed or recorded as "overridden by <document and section>". The skill's own files (`assets/`, `scripts/`) are never edited to clear a check |

## The report

Each UI ticket keeps a report in the git-ignored `.taste-skill/<ticket ID>.md` and pastes it into the PR body:

- the skill version and pinned commit;
- the finish-gate result, per round;
- what the skill improved (one line each);
- every skill rule not applied, with the document and section that overrode it;
- screenshots at 390, 768, 1024 and 1440 px (paths in the report, not committed).

## For reviewers and the QA gate

- A missing or failing Taste report on a UI ticket is a **blocker** (standing rule 21).
- A **deviation from the design spec, the mock-up as the spec applies it, or the Brand Guidelines** is a blocker, whatever the skill suggested.
- A skill suggestion that the design spec or the Brand Guidelines rule out is **never** a finding.
