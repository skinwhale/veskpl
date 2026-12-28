# AGENTS.md — binding rules for coding agents

This repository builds the **Velskins pre-launch site** on `velskins.com`. It will hold real people's Steam identities and e-mail addresses, run a real prize draw, and sit on the domain of a marketplace whose proposition is that it shows its numbers. Read this file first, every session. Module `AGENTS.md` files (`src/server/*/AGENTS.md`) add module invariants; when they are stricter, they win.

**`docs/plan/development-plan.md` is the single source of truth for what gets built.** It changes only with founder authorisation, and never by you. **`docs/plan/ticket-register.md`** says what runs next.

---

## 1. Reading order

1. This file.
2. The ticket's entry in `docs/plan/development-plan.md` (by ID **and** title), plan §0, §2, §4, and the epics around it.
3. Every path on the ticket's **Docs** line, every change-inventory row (`CI-NNN`) and mock-up screen it names.
4. The `AGENTS.md` of each module you touch.
5. `docs/engineering/standards.md` and `docs/testing/strategy.md#definition-of-done`.
6. Every open question the ticket names in `docs/open-questions.md` (and, for `OQ-NN`, `docs/sources/main-platform/open-questions.md`).
7. The source sections it cites: `docs/sources/` (Business Plan **BP**, Brand Guidelines **BG**, Technical Decisions **TD**). Read only; never edit. **This repository is public; `docs/sources/` and `docs/00-valstara-prelaunch-review.md` are local only** (ignored by git, present on the development machine). Never commit, force-add or quote them at length in anything that is committed or posted, such as a PR body.

## 2. The rules that break most often

1. **Nothing counts a member who is not verified.** A member is verified when they signed in with Steam **and** confirmed their e-mail. Not the leaderboard, not a giveaway entry, not a referral, not the broadcast list, not the export.
2. **The SteamID64 is the identity.** It is a string in TypeScript and `text` in PostgreSQL, never a JS `number`. It comes only from a Steam OpenID 2.0 response that this server verified (`check_authentication`, nonce replay, return URL, claimed-ID format) (TD §17, ADR-001).
3. **Attribution is server-side, signed, first touch and immutable**: one referrer per referred SteamID64, written once (TD §15, ADR-005). No client-side attribution.
4. **No invented value.** A number, prize, date, handle, image or rule that the sources do not give comes from a setting (`docs/config/settings-registry.md`); while the setting is empty, the element is not shown. **Nothing from the mock-up's sample data is ever copied** (`docs/design/design-spec.md` §8).
5. **No Valstara leftovers in what you touch**: no Valstara name, domain, colour, font, date, string, URL, asset, ambassador term, early-access or reward-ladder logic. Code for a removed feature is deleted, not disabled (`docs/change-inventory.md`).
6. **No non-essential cookie, no storage identifier, no fingerprinting, no third-party request from a rendered page.** The member session cookie (HttpOnly, Secure, SameSite=Lax) is the one cookie, and it is strictly necessary (ADR-002). Cloudflare Turnstile on protected forms is the one third-party script. The Steam OpenID redirect happens only when the visitor presses the button.
7. **Copy follows the Brand Guidelines**: no forbidden word (BG §4.4, `docs/brand/copy-rules.md`), required phrases where they apply, fees stated as targets until OQ-04 is answered, comparisons dated and sourced (BG §7.5). All prose lives in the copy layer (`src/copy/`) or `src/content/`. No literal colour, font, radius, spacing or duration in a component.
8. **UI tickets use the Taste Skill, and the Velskins design wins.** A ticket whose plan entry carries `**Design skill:** Taste Skill (required)` loads the `design-taste-frontend` skill first and runs its finish gate (`docs/engineering/taste-skill.md`). The design spec, the mock-up screen as the spec applies it, the Brand Guidelines, the tokens and the copy rules always override the skill: no dealt palette, no stand-in images, no invented copy, no motion beyond design spec §3.4.

## 3. Hard rules, in full

1. Every public, unauthenticated write route verifies Turnstile **server-side first**. A write authenticated by a single-use signed token or by the member session (with its CSRF token) uses that in place of Turnstile. Rate limiting applies to every kind.
2. E-mail is **normalised before any uniqueness check**; one verified e-mail per member.
3. **One attribution per referred SteamID64**, enforced by a database constraint; written once. Self-referral by SteamID64 is rejected.
4. **One e-mail per business key**, and **suppression is re-checked at dispatch**.
5. **Tokens are stored only as hashes** — verification tokens, session tokens, partner dashboard tokens. A replayed verification token returns success, not an error.
6. **Every giveaway entry stamps the rules version and rules hash in force when it accrues.** Entry never depends on marketing consent. Entries need a non-limited Steam account and a verified e-mail (BG §7.4).
7. **A draw is not published until it reproduces** from its recorded seed and snapshot hash.
8. **A full IP address is never stored, logged or returned** — truncate, then hash with the server-side pepper.
9. **No analytics event property carries personal data.** No public response carries another person's data, except the public name on the leaderboard: the member's Steam profile name, or the anonymous handle while none is stored or shown (OQ-19).
10. **The audit log is append-only**, by database permission.
11. **Every sweep, export and bulk operation caps its batch size.**
12. **Every state that waits on a person has a defined expiry and a defined fallback.**
13. **Business logic lives in server modules, not in routes. Only `src/server/db` issues SQL.** Third-party services are called only through their provider module.
14. **Every feature sits behind its registered flag** with a code-level fail-safe default, and the flag-off path is tested (`docs/features/README.md`).
15. **Configurable values come from the settings registry** (`docs/config/settings-registry.md`), validated with Zod at boot. Never hard-code a value the registry lists.
16. **Every input is validated with Zod at the boundary** (HTTP, form, OpenID response, Steam Web API response, job payload, setting, import file). Every error maps to the closed code set in `docs/api/README.md#closed-code-set`; do not invent codes.
17. **No secrets** in code, tests, fixtures, logs, error messages or analytics. Placeholders only in `.env.example`.
18. **Docs and ADRs update in the same PR** as behaviour changes. Doc drift is a review blocker.
19. **A ticket that creates a structure also creates its constraints** (permissions, indexes, checks, triggers).
20. **Your ticket is self-contained.** If an acceptance criterion needs another ticket's work, the plan is wrong: stop and report.

## 4. Stop and ask

You never make a product, money, legal, security or scope decision that the documents do not already make. **Stop — write no speculative code — if any of these is true:**

- The ticket is ambiguous, or its ID and title point at different entries.
- The ticket contradicts a source document, an ADR, the design spec, another ticket or the wider plan.
- The ticket depends on an open question that is not `answered` (`docs/open-questions.md`, or a main-platform `OQ-NN`). A ticket whose plan entry says **Status:** blocked is never started.
- A dependency is not `done` in the register.
- A Verify-first result it needs (`docs/verification/`) is missing.
- Correct work needs something outside the ticket's scope, a new paid service, a new runtime dependency that reaches the browser, or a founder action.

Reply with this block, then the result block your prompt asks for:

```
BLOCKED: <one-sentence question>
Context: <ticket ID, document and section>
Options:
  1. <option> — <consequence>
  2. <option> — <consequence>
Recommendation: <option number and why>
```

**Registered stand-ins — founder decision 2026-12-15.** Work never stops and waits for an answer only the founder can give, except on security, gates or anything that cannot be undone. When a missing founder input or an open question would stop a ticket, the tech lead settles it with a registered stand-in, numbered like `P-001`. This covers legal text, giveaway or competition rules, prize details, prices, fees, claims, wording, names, handles, dates, images, links, personal-data choices, and product or scope choices the documents do not settle. Then do not stop:

- Do exactly what its instruction says. Content becomes clearly marked dummy content (lorem ipsum, "Placeholder: legal text to come") or a setting's value; a choice becomes the option the tech lead names, kept easy to change; personal data gets the option that collects, keeps and shares the least.
- Mark the place with `FOUNDER-INPUT P-001` in a comment next to it. Where the file cannot hold a comment (JSON), name the file and key in the record instead.
- Add a row to `docs/open-questions.md` §6, "Placeholders to replace before go-live": the number, what the founder must supply or decide, where the stand-in is, and the open question it belongs to. The open question stays open.
- Finish the ticket.

A stand-in never collects, sends, spends, publishes or deletes anything real. Never change a test, gate or check for a stand-in: if a check refuses it, leave that part out or switched off. Without a registered number, a stand-in is a defect. Security, gates and irreversible steps are never given a stand-in: those stop and wait for the founder. Every stand-in is replaced before go-live (E10-06). Legal pages are placeholder routes until then (`docs/legal/compliance.md`).

**Never resolve an ambiguity by assumption, and never edit the plan yourself.** The one exception: a decision session (`docs/engineering/prompts/06-decision.md`) writes an accepted decision onto its ticket's entry in one `docs(plan)` commit. Only the pre-push step (`07-pre-push-checks.md`) touches `docs/plan/ticket-register.md`, to mark its own ticket done. **Answers to open questions come only from the founder**; the tech lead records them.

## 5. Scope discipline

- Implement **exactly** what the ticket's **Build** section specifies. No scope creep, no unrequested refactors, no dependency bumps, no scaffolding for future tickets, no TODO without a ticket ID, no commented-out code.
- **Permanently out of scope:** a consent banner · device fingerprinting (OQ-33 decides what "device" means) · GA4, Meta or any ad pixel · passwords · an i18n framework · SMS · a hosted waitlist or referral SaaS · a public API · any write into the main platform's database · early access, tiers, coupons or discounts · manufactured scarcity (fake counts, fake queues, a countdown to anything but the real launch date) · entries for Instagram, TikTok or YouTube (BG §7.4).
- A new runtime dependency only if the ticket requires it: name, why, licence and what it loads in the browser go in the PR. **No new paid service** without the founder.

## 6. Testing

Every ticket implements **every test on its Tests line**, unit tests for new logic, and integration tests where it wires components together. Concurrency is tested under real concurrency against a real database. Time-dependent logic injects a clock. **A test that would still pass if the feature broke is a defect.** Details: `docs/testing/strategy.md`.

## 7. Before you commit

```
docker compose -f infra/compose/docker-compose.yml up -d     # only after E1-01 renamed the stack
npm run check
npm run test:changed -- <each test file on your ticket's Tests line>
```

The full suite runs in CI on the pull request (`docs/engineering/ci-cd.md#local-checks`). Fix every failure. **Never skip, delete or weaken a test or gate to get green**, except a test that belongs to a feature your ticket removes, which goes with it. Work on `feat/<ticket-id>-<slug>` from `main`; Conventional Commits including the ticket ID. **Do not push or open a PR** — that happens after the pre-PR review and the pre-push checks, and never with `--force`.

## 8. Pull requests

One ticket per PR. The PR body: ticket ID and title, each acceptance criterion with its evidence, the check summary, docs changed, follow-ups found (not fixed), any `BLOCKED` notes, new dependencies and what reaches the browser. A ticket whose plan entry says **Review:** human (auth, referrals, attribution, export, admin, personal data) is labelled `human-review-required` and needs the founder's approving review.

## 9. Reference

| Need                                       | Document                                      |
| ------------------------------------------ | --------------------------------------------- |
| Map of the docs                            | `docs/README.md`                              |
| What runs next                             | `docs/plan/ticket-register.md`                |
| What each ticket builds                    | `docs/plan/development-plan.md`               |
| The ticket cycle, review cap and decisions | `docs/engineering/prompts/00-USAGE.md`        |
| Module boundaries                          | `docs/architecture/modules.md`                |
| Tables and columns                         | `docs/data/model.md`                          |
| Routes and error codes                     | `docs/api/README.md`                          |
| Settings and defaults                      | `docs/config/settings-registry.md`            |
| Flags                                      | `docs/features/README.md`                     |
| Definition of done                         | `docs/testing/strategy.md#definition-of-done` |
| Unanswered questions                       | `docs/open-questions.md`                      |
