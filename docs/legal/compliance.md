# Legal and compliance

Status: **out of scope for this plan** (brief rule 8). Hosting provider choice, legal texts and compliance are founder decisions with their advisers. This file records what the code does in their absence and which open questions hold the decisions. It contains no legal text and no legal advice.

## What the code does

- `/privacy` and `/terms` are **placeholder routes**: they render "This page will be published before the site opens." and nothing else (E5-16). The Valstara legal pages and `/privacy/storage` are removed. Until E5-16 replaces them, `/privacy` and `/privacy/storage` still serve the inherited texts in `src/content/`, whose cookie sentence names `__Host-velskins_session` (founder decision 2026-12-25, D-167 item 1).
- Giveaway 1 rules are published only as founder-supplied text (P-09, PL-OQ-06), as versioned content with a hash; `giveaway.open` stays off until then.
- No age confirmation: PL-OQ-13 was answered on 2026-12-20 with no age question; Steam's own age requirement applies (E2-05, E4-07).
- The data subject request routes (`/dsr`, export and erasure) are kept and extended to Steam data and sessions (E4-01, E4-02).
- The session cookie is strictly necessary (ADR-002); whether any notice is required is PL-OQ-14.

## Cloudflare Turnstile processor disclosure

**Status: FOUNDER RISK ACCEPTANCE — LEGAL REVIEW WAIVED.** Not reviewed by a lawyer; review required before go-live (plan E1-01 founder decision 8; go-live item 1 in the plan). Answers PL-OQ-14 (d) for Turnstile only.

**Wording:** drafted by the agent at the founder's request on 2026-12-16 (D-007, option A), from Cloudflare's [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/) and the storage the site's own rendered-page checks observe (`test/storage-inventory.test.mjs`, `test/e12-05-cloudflare.test.mjs`). Nothing is copied from Valstara. **Approved by the founder as written on 2026-12-16.**

### Notice shown to visitors

> **Why there is a check on this form**
>
> To keep bots and fake sign-ups out, this form uses Cloudflare Turnstile. When you open the form, Cloudflare checks your connection and browser: your **IP** address, technical details of your secure (**TLS**) connection and your browser's **user-agent**. It uses them only to tell people from bots. While the form is open, Cloudflare keeps one small entry (`cf.turnstile.u`) in your browser's local storage on its own address, `challenges.cloudflare.com`. Velskins sets no cookie for this, does not read that entry and does not use it to track you. Cloudflare provides the check for us; it also uses these signals to improve its bot detection, for which it is responsible itself. Without the check, the form cannot be sent.

### The facts the notice states

| Fact | Value |
|---|---|
| Purpose | Security of the form the visitor submits (bot and abuse defence) |
| Legal basis for the storage access (ePrivacy Art. 5(3)) | Strictly necessary for the security of the form the visitor submits |
| Signals Cloudflare processes server-side | **IP**, **TLS**, **user-agent** (the addendum also names the sitekey and origin) |
| Storage | Origin `https://challenges.cloudflare.com`, key `cf.turnstile.u`, local storage, only while a protected form is active |
| Velskins' own storage or cookie for Turnstile | None; the site runs no device-fingerprinting API |
| Cloudflare's role | Processor when it provides the check to Velskins; its own controller when it uses the signals to improve its bot detection (addendum) |
| Advertising | The addendum states the signals are used solely to detect and block bots |
| Where visitors see it | Next to each protected form and in the privacy notice, once those are published (copy tickets; `/privacy` stays a placeholder until PL-OQ-14 (d) is fully answered) |

## Open questions that hold the decisions

| Subject | Question |
|---|---|
| Privacy notice, terms, data controller, contact | PL-OQ-14 |
| Age requirements | PL-OQ-13 (answered 2026-12-20: no age question) |
| Giveaway 1 rules, eligibility, winner checks | PL-OQ-06, main OQ-03, OQ-18, OQ-42 |
| Data after launch and retention | PL-OQ-15 |
| Hosting, DNS, sending domains | PL-OQ-14 |

PL-OQ-14 and PL-OQ-15 were answered on 2026-12-20. Go-live (E10-06) still needs the legal texts and the controller's details (P-011) and the Giveaway 1 rules (P-012).
