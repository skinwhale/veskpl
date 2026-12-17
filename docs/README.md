# Velskins pre-launch — documentation map

Status: index of every document. Written 2026-12-15. Start with [`../AGENTS.md`](../AGENTS.md).

| Area | Document | What it holds |
|---|---|---|
| **Sources** (read only; local only) | `sources/` | BP v1.1, BG v1.0, TD v1.0 — the founder's authority. Kept on the development machine, not in this public repository |
| | `sources/main-platform/` (local only) | Snapshots (2026-12-15) of the main platform's open questions, referrals spec, tokens and copy rules |
| **Review** (local only) | `00-valstara-prelaunch-review.md` | The copied Valstara code: architecture, features, Valstara-specific content, baseline results, copy record |
| **What changes** | [`change-inventory.md`](change-inventory.md) | Every part of the copied code classified KEEP / REBRAND / CHANGE / REMOVE / NEW, with sources and tickets |
| **Open questions** | [`open-questions.md`](open-questions.md) | PL-OQ-01 … PL-OQ-20 and the main-platform OQs that affect tickets; contradictions found |
| **Plan** | [`plan/development-plan.md`](plan/development-plan.md) | Governance, prerequisites, standing rules, milestones, gates, every ticket |
| | [`plan/ticket-register.md`](plan/ticket-register.md) | Execution order, status, blocking table |
| **Design** | [`design/design-spec.md`](design/design-spec.md) | Pages, sections, components, states, data sources, copy keys; the founder's note verbatim |
| | [`design/mockups/`](design/mockups/) | The mock-up (full page and 12 crops); visual reference only, sample data never copied |
| **Brand** | [`brand/tokens.md`](brand/tokens.md) · [`brand/copy-rules.md`](brand/copy-rules.md) | Pre-launch application of BG §4–§6 |
| **Architecture** | [`architecture/overview.md`](architecture/overview.md) · [`architecture/modules.md`](architecture/modules.md) · [`architecture/fallbacks.md`](architecture/fallbacks.md) | Stack, target module layout, degradation rules |
| | [`architecture/adr/`](architecture/adr/) | Decisions that differ from Valstara (ADR-001 … ADR-012) and the inherited baseline |
| **Data** | [`data/model.md`](data/model.md) · [`data/export-contract.md`](data/export-contract.md) | Schema changes; the JSON Lines hand-over to the main platform |
| **API** | [`api/README.md`](api/README.md) | Routes and the closed error-code set |
| **Configuration** | [`config/settings-registry.md`](config/settings-registry.md) · [`features/README.md`](features/README.md) | Settings with defaults; flags |
| **Modules** | [`modules/`](modules/) | Identity, referral, partner, giveaway, campaigns, comparison, e-mail, admin, platform |
| **Security** | [`security/threat-model.md`](security/threat-model.md) | Threats, controls, redaction, human-review paths |
| **Legal** | [`legal/compliance.md`](legal/compliance.md) | Out of scope: placeholders and the open questions that hold the decisions |
| **Testing** | [`testing/strategy.md`](testing/strategy.md) | Tiers, invariants, what a reviewer may require, Definition of done, baseline |
| **Engineering** | [`engineering/standards.md`](engineering/standards.md) · [`engineering/git-workflow.md`](engineering/git-workflow.md) · [`engineering/ci-cd.md`](engineering/ci-cd.md) | Coding standards, branches and PRs, CI and local checks |
| | [`engineering/taste-skill.md`](engineering/taste-skill.md) | The Taste Skill for UI tickets, and why the design spec wins over it |
| | [`engineering/prompts/`](engineering/prompts/) | The seven agent prompts and their usage guide |
| **Verification** | [`verification/`](verification/) | Verify-first records (VF-01, VF-02) |
| **Operations** | [`ops/README.md`](ops/README.md) | Runbooks written by E6-03, E10-06, E10-07 |

**Precedence when documents disagree:** the plan for what is built; the sources (BP, BG, TD) for facts and product rules; BG over the mock-up for brand rules (after the founder answers PL-OQ-12); the main platform's spec for the export contract. Every disagreement found is an open question, never a silent choice.
