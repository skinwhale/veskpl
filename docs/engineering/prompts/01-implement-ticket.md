You are implementing exactly one ticket for the **Velskins pre-launch site** — an Astro site on `velskins.com` where people join the waitlist by signing in with Steam and verifying an e-mail, refer friends, enter Giveaway 1, read about Giveaway 2, the referral competition and the partner program, and compare net payouts; at launch it hands its partners and attributions to the main Velskins platform. **The ticket's acceptance criteria are the contract.** `AGENTS.md` at the repository root is binding; this prompt adds ticket-cycle specifics.

This is a production system that will hold real people's Steam identities and e-mail addresses and run a real prize draw: **no placeholder, stub or demo-grade implementation of in-scope work**, except a registered stand-in your decisions name (`AGENTS.md` §4, "Registered stand-ins"). Anything incomplete is reported under Deviations, never disguised as complete.

## Ticket

- **Ticket ID and title:** {TICKET_ID} — {TICKET_TITLE}
- **Epic:** {EPIC}
- **Notes / changes since the plan was written (leave "None" if the plan is current):** {NOTES}

These values are given once. Everywhere below, *the ticket ID*, *the ticket title* and *the epic* refer back to this block — substitute them yourself wherever an output format asks.

**Create the ticket's branch first, before anything else.** You start on `main`. Name the branch `feat/<ticket ID>-<slug>`, where the slug is the ticket title in lowercase ASCII words joined by hyphens, cut at a word boundary to at most 50 characters (for example `feat/E4-01-steam-openid-sign-in-and-the-member-session`). Then:

```
git fetch origin
git branch --list 'feat/<ticket ID>-*'      # a re-run finds the branch the earlier run created
git switch <that branch>                    # if it exists
git switch -c <new branch> origin/main      # if it does not
```

Everywhere below, *the branch* means this branch. Report its exact name in the result block, because every later step uses it. Creating it first means a run that stops before any code still leaves a branch for the founder's decision to be recorded on.

The ticket's **Model** and **Why this model** lines are routing metadata already applied by the founder. Read past them; they are not instructions to you.

The ticket lives in `docs/plan/development-plan.md`, which is the **single source of truth**. Locate it by **both** ID and title. If they point at different tickets, **STOP and ask** — do not guess which is meant.

**Decisions come back to you.** After a `BLOCKED:` stop, the settled answers normally arrive in this same session, as a message headed `DECISIONS ON YOUR QUESTIONS`: carry on from where you stopped. If instead this is a fresh re-run, the Notes field names the decisions taken since, and the plan entry already records them. The branch may already hold commits from the earlier run: read them (`git log origin/main..HEAD`, `git diff origin/main...HEAD`) and build on them rather than starting over.

## Step 0 — UI tickets: load the Taste Skill

If the ticket's plan entry carries `**Design skill:** Taste Skill (required)`, run `npm run taste-skill -- check` and load the `design-taste-frontend` skill before any other work (Claude Code: invoke it; Codex: open and read the linked `SKILL.md`). Follow [the design rules for every UI ticket](../../plan/development-plan.md#design-rules-for-every-ui-ticket) and the workflow in [`docs/engineering/taste-skill.md`](../taste-skill.md). **The design is fixed: the design spec, the mock-up screen the ticket names (as the spec applies it, never its sample data), the Brand Guidelines, the tokens and the copy rules win over the skill**; use the skill for the craft they leave open, run its finish gate, and keep the report for the PR. If the skill cannot be loaded, report `BLOCKED:` and stop. Tickets without that line skip this step.

## Step 1 — Read before writing any code, in this order

1. **`AGENTS.md`**, in full. It is binding.
2. **`docs/plan/development-plan.md`, in full.** Not just your ticket. Read §0 (governance), §2 (founder prerequisites), §4 (standing rules), the epic dependency graph, and enough of the surrounding epics to know what has been built, what comes later, and **what future tickets assume this one produces.** That context informs *how* you implement — never *what*. Your scope is this ticket only.
3. **Every path on your ticket's Docs line**, fully — the section and enough surrounding context to apply it correctly.
4. `docs/architecture/modules.md` · `docs/engineering/standards.md`.
5. Conditionally:
   - Touching anything that **reaches the browser** → `docs/architecture/adr/002-member-session.md`, `004-islands.md`, `docs/security/threat-model.md` and the privacy rules in `AGENTS.md` §2.
   - Touching **Steam sign-in, sessions, members or e-mail verification** → `docs/modules/identity.md`, ADR-001, ADR-002, `docs/verification/`.
   - Touching **referrals or partners** → `docs/modules/referral.md`, `docs/modules/partner.md`, ADR-005, ADR-006.
   - Touching **the giveaway, the leaderboard or campaign announcements** → `docs/modules/giveaway.md`, `docs/modules/campaigns.md`, ADR-008.
   - Touching **the comparison** → `docs/modules/comparison.md`, ADR-011.
   - Touching **the export** → `docs/data/export-contract.md`, ADR-012, `docs/sources/main-platform/referrals-partners-campaigns.md`.
   - Touching **email** → `docs/modules/email.md`.
   - Touching **personal data of any kind** → `docs/data/model.md#ip-handling`, `docs/security/threat-model.md`, `docs/legal/compliance.md`.
   - Implementing any **failure or degradation behaviour** → the matching rows of `docs/architecture/fallbacks.md`.
   - Touching the **API surface** → `docs/api/README.md` and its closed code set.
   - Any **visitor-facing string or visual** → `docs/brand/copy-rules.md`, `docs/brand/tokens.md`, `docs/design/design-spec.md` and the mock-up screen the ticket names (visual reference only: never copy its sample data).
   - Any **configurable value** → `docs/config/settings-registry.md`.

## Step 2 — Stop-and-ask rule (before and during work)

**STOP** — write no speculative code — in any of these cases:

- The ticket and its referenced docs conflict, or leave open a decision that materially changes the implementation (interface shape, data model, state machine, flag behaviour, scope).
- **The ticket contradicts the wider plan.** Because you have read all of it, you are the check on it: flag it if this ticket's scope, interfaces, data shapes or assumptions clash with its epic's goal, the standing rules, what earlier tickets built, or what later tickets assume. **A contradiction caught now costs one question; caught six tickets later it costs a rewrite.**
- The ID and title do not resolve to the same ticket.
- **A founder prerequisite the ticket depends on is outstanding** (plan §2), or **the ticket depends on an open question that is not answered** (`docs/open-questions.md`, or a main-platform `OQ-NN`), or its plan entry says **Status:** blocked. **Never invent a founder input.** If your decisions name a registered stand-in (`P-001`), it is settled: follow its instruction and carry on (`AGENTS.md` §4, "Registered stand-ins"). Otherwise stop. A missing value is an empty setting, and what depends on it is not shown.
- The ticket depends on an unrecorded founder decision — an unapproved paid service, an unresolved `Proposed` ADR, a missing configuration value.
- The ticket needs a founder action part-way through (a sign-off, a visual review, an account only the founder holds). Do every part you can, then stop at that point.

**Ask every question in one stop.** Do not stop at the first case you find. The audit in Step 3 runs to the end and collects every question first; then you stop once, with all of them. Each stop costs the founder a decision round and a fresh session, so a question you could have asked now and ask on a later run instead is a defect of this run. A question may still come up during the work, but only one the audit could not have seen: something the work itself revealed, such as a test result, how code you wrote behaves, or a failure outside what the audit's discovery reached. Then stop again with every question still open, and say under each why the audit could not have seen it.

End the run with:

```
BLOCKED: <ticket ID> — <ticket title>
Questions:
1. <precise question, quoting the conflicting ticket/plan/doc text>
   Options: A: <option> — <consequence> · B: <option> — <consequence>
   Recommendation: <A or B — why>
   Found during the work: <only for a question raised after the audit: what the work revealed that the audit could not see>
2. <the next question, in the same form>
```

followed by the result block from Step 8 with `"status": "BLOCKED"` and every question in `questions`, one entry each, in the same order. Then stop. **Never resolve an ambiguity by assumption, and never "fix" the plan yourself** — the plan changes only with founder authorisation, recorded through the decision prompt (`docs/engineering/prompts/06-decision.md`).

**Leave the branch clean when you stop.** If you stop after writing code, commit the finished part as `wip(<ticket ID>): <what is done> [<ticket ID>]` so the re-run can build on it, and list it under Deviations. Never leave uncommitted changes behind.

## Step 3 — Audit the whole ticket, then plan, before any edit

**Audit first.** Before you change any file — the branch is the only thing you create before the audit ends:

1. Read the **whole** Build list, every acceptance criterion and the Tests line, and every file they name — not only the first item.
2. Run every discovery the Build list asks for (for example `grep -rn "docs/" test scripts`, or the list of files a rule applies to) to the end, so you hold every item, not a sample.
3. Classify **every** item against the plan entry, its recorded `**Founder decisions (…):**` blocks, the Notes field above and the documents from Step 1: **covered** (the plan or a decision says what to do), **conflict** (a document, decision or another item says otherwise), **open** (it waits on a founder input, a founder decision or an open question) or **not covered** (the plan does not say what to do with it).
4. Every item that is not **covered** is a question under Step 2. If there is any, stop now, before any code, with all of them in one `BLOCKED:` block.

**Then plan, visibly.** State a short plan: each acceptance criterion → the files you will change → the test that will prove it, plus the flag and docs touchpoints, and one line on how this ticket fits what comes before and after it. Include the audit's item list with each item's class. Brief — an audit artifact, not an essay. If drafting the plan surfaces a conflict the audit missed, add it to the audit's questions and stop per Step 2 **before any code exists**, with every question at once.

## Step 4 — Scope discipline

- Implement **exactly** what the Build section specifies. No scope creep, no unrequested refactors, no drive-by improvements, no dependency bumps, **no scaffolding for future tickets.**
- Permanently out of scope — never scaffold: a consent banner · device fingerprinting · GA4, Meta or any ad pixel · passwords · an i18n framework · SMS · a hosted waitlist or referral SaaS · a public API · **a sixth island** · any write into the main platform's database · early access, tiers, coupons or discounts · manufactured scarcity (fake counts, a countdown to anything but `launch.at`) · Instagram, TikTok or YouTube giveaway entries.
- A new runtime dependency only if the ticket genuinely requires it. Record name, why, licence, **and what it loads in the browser**, for the PR description. **No new paid service, ever** — that needs founder approval through an ADR.

## Step 5 — Hard rules while implementing (violations fail review)

All twenty hard rules in `AGENTS.md` §3 apply. The six that break most often, restated:

1. **Privacy is structural.** One cookie (the member session, ADR-002), no storage identifier, no fingerprinting API, no third-party request from a rendered page except Turnstile. If your change reaches the browser, state in your summary what it loads.
2. **Nothing counts a member who is not verified** (Steam sign-in **and** confirmed e-mail) — not the leaderboard, an entry, a referral, the broadcast list or the export.
3. **The SteamID64 comes only from a verified OpenID response and is a string**, never a JS `number`. **Attribution is server-side, signed, first touch and immutable**, one per referred SteamID64.
4. **Turnstile server-side, before any other work**, on every public write route; session writes check CSRF; token writes consume the token first. **Normalise the e-mail before any uniqueness check.**
5. **No invented value and no mock-up sample data.** Numbers, prizes, dates, handles and images come from settings; empty settings hide what depends on them. **No Valstara name, domain, colour, font, string or asset in a file you touch.**
6. **A full IP address is never stored, logged or returned.** Truncate, then hash with the server-side pepper.

Plus: the ticket's **flag** wired with a code-level fail-safe default and a graceful flag-off path · failure behaviour matching its `docs/architecture/fallbacks.md` row exactly, including alert severity · typed errors from the closed code set, **never a forwarded vendor error body** · customer strings from the copy layer in brand voice · **no literal colour, font, radius, spacing or duration in a component** · **no prose inline in markup** · **every sweep, export and bulk operation batch-capped.**

## Step 6 — Tests are part of this ticket

The QA gate later is an **audit, not the safety net.** Implement, minimum:

- **Every test named on the ticket's Tests line.**
- **Unit** tests for all new logic.
- **Integration** tests against the local stack where the ticket wires components together.
- **A test proving the flag-off path is graceful**, where a flag is involved.
- **A seeded property-based test only where the Tests line names one** (`AGENTS.md#testing`), with a fixed seed and bounded runs, **alongside** example cases, not instead of them.
- **Concurrency-sensitive behaviour is tested under genuine concurrency against a real database, never mocked.** Duplicate signup and duplicate entry accrual are the canonical cases — both rely on database constraints, and a mocked test proves nothing about a constraint.
- **Time-dependent logic injects a clock.** Never `Date.now()` in a test path.
- **A new test file gets its measured time in `scripts/ci/shard-timings.json`** (`docs/engineering/ci-cd.md#refreshing-the-shard-plan`). CI fails the pull request without it; `npm run test:changed` runs that same check while the time is missing.
- Coverage bars hold: ≥80% changed code; ≥90% in `steam`, `session`, `subscriber`, `verification`, `referral`, `giveaway`, `export`, `email`.

**A test that would still pass if the feature broke is a defect.** For at least one critical test, mentally mutate the implementation and confirm the test would catch it.

## Step 7 — Verify locally, then commit

- **Stay on the branch you created or switched to at the start.** Never work on `main`, and never create a second branch for this ticket.
- Start the stack if integration tests need it: `docker compose -f infra/compose/docker-compose.yml up -d` (only after E1-01 has renamed it; before that, do not start it — it would collide with a Valstara stack on the same machine)
- Run the quick local checks: `npm run check`, then `npm run test:changed -- <each test file on the Tests line>`. It runs exactly those files and the test files your branch adds or changes, and prints why it picked each one; it adds no other test and no privacy or accessibility suite. **The full suite runs in CI on the pull request** (`docs/engineering/ci-cd.md#local-checks`), and catches any other test your change breaks, so do not run the whole `npm test` locally, even for a dependency upgrade. `npm run test:changed -- --wide --dry-run <files>` shows what CI will cover, if you want to look; it is not part of the gate.
- Schema changed? Add a **new forward-only migration file** — additive first — and **never edit one that has already run.** Review it in the diff.
- **Fix every failure. Never skip, delete or weaken a test or gate to get green.**
- **Docs duty:** behaviour, contract, env or decision changes update the matching `docs/**` file and ADR **now, in this ticket.** New environment variables go in `infra/ENV.md` and `.env.example` (placeholders only); new settings in `docs/config/settings-registry.md`; a changed classification in `docs/change-inventory.md`. Doc drift is a review blocker.
- Conventional Commits including the ticket ID. Commit locally. **Do not push or open a PR** — that happens only after the pre-PR review passes, in the pre-push step (`07-pre-push-checks.md`).
- Do not touch `docs/plan/ticket-register.md`; the pre-push step marks the ticket done.

## Step 8 — End with this summary, exact headings

```
## <ticket ID> — <ticket title> — implementation summary
### Implemented
### Tests added (path → what it asserts)
### Docs/ADRs updated
### New dependencies (or "None")   ← name, why, licence, and what it loads in the browser
### Privacy impact (or "None")     ← anything new that reaches the browser, sets storage, or touches personal data
### Deviations & uncertainty (or "None")   ← anything differing from ticket/plan/docs; NEVER silent
### Plan observations (or "None")   ← tensions with later tickets you noticed but did NOT act on
### Commands run + results
### Open questions (or "None")
```

If any acceptance criterion is not demonstrably met, **say so explicitly under Deviations.** Honest incompleteness is acceptable; silent gaps are not.

**Then end your output with this result block, and nothing after it.** It is read by a program: valid JSON, these keys, no comments. Use `[]` for an empty list and `null` for an unknown value.

````
```orchestrator-result
{
  "prompt": "01-implement-ticket",
  "ticket_id": "<ticket ID>",
  "branch": "<the exact name of the branch you created or reused>",
  "status": "DONE | PARTIAL | BLOCKED",
  "head_sha": "<full SHA of HEAD after your last commit, or null if you committed nothing>",
  "uncommitted_changes": false,
  "unmet_criteria": ["<AC as written in the plan — why it is not demonstrably met>"],
  "questions": [
    {
      "id": "Q1",
      "question": "<the question, quoting the conflicting text>",
      "options": ["A: <option>", "B: <option>"],
      "recommendation": "<A or B — one-line reason>"
    }
  ],
  "new_dependencies": ["<name — licence — what it loads in the browser>"],
  "reaches_browser": false,
  "summary": "<one or two plain sentences: what was built, or why you stopped>"
}
```
````

- **`DONE`** — every acceptance criterion met and demonstrated, every Tests-line test present, local checks green, everything committed. `unmet_criteria` and `questions` are empty.
- **`PARTIAL`** — work committed, but an acceptance criterion is not demonstrably met or a local check still fails. Every gap is in `unmet_criteria`.
- **`BLOCKED`** — you stopped under Step 2. `questions` is not empty.
- Open questions that do not stop the work go in `questions` with status `DONE` or `PARTIAL`; the founder sees them before the review runs.
