# Copy rules (pre-launch)

Status: authoritative for every visitor-facing string on the site and in its e-mails. Source: BG §4, §5, §7.4, §7.5, §9.2, through the main platform's [`../sources/main-platform/copy-rules.md`](../sources/main-platform/copy-rules.md), which applies here in full. This file adds what is specific to the pre-launch site.

## 1. Where strings live

All strings in the copy layer `src/copy/*.ts` (keys per [`../design/design-spec.md`](../design/design-spec.md) §9) or as Markdown in `src/content/`. No prose inline in markup. A string that states a fact carries a source comment (`// BP §8.4`).

## 2. Voice

British-neutral plain English, sentence case, no exclamation marks, figures as numerals, **lead with the number**, **say when** (dates with time zone), **constraints up front**, **facts, never digs** about other marketplaces (main copy rules §1).

## 3. Required phrases on this site

| Where | Text |
|---|---|
| Header, hero, every Steam sign-in button area | "Verify the exact URL: velskins.com" |
| Hero, join block, footer, trust strip | "We will never ask for your Steam API key." |
| Every fee figure before OQ-04 is answered | marked as a target ("1.8% target", or a footnote "Fee figures are targets until confirmed with our payment providers.") |
| Every comparison figure | date checked and source (BG §7.5) |
| Every campaign surface | prize, how to enter, how it is drawn, when, and a link to the rules (BG §4.5) |
| The competition section | that joining the waitlist does not enter the competition (design spec §4.9) |

## 4. Forbidden

The full list in main copy rules §3 (BG §4.4), scanned as whole words, case-insensitive, **including inside a negation** ("no betting" fails). Also forbidden on this site: any Valstara name, domain or string; "early access"; tier, milestone, coupon and discount wording; "ambassador"; "for life" for regular users' referrals (PL-OQ-12 d); "cheapest" or "best payout" without date and source; "instant payout(s)".

## 5. Campaign wording

Use: prize, draw, entry, randomly selected, rules, eligible, published in advance, audited draw, community meter, prize pool (BG §4.5). Never: pot, jackpot, luck, odds, win big, provably fair.

## 6. Placeholders

A placeholder string for a founder input exists only as a registered stand-in (`AGENTS.md` §4, "Registered stand-ins"): clearly marked dummy text, marked `FOUNDER-INPUT P-NNN`, listed in `docs/open-questions.md` §6 and replaced before go-live. Otherwise a missing prize name, date, handle or legal text is a missing setting: the element is not rendered.
