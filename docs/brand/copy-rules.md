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

BG §4.4 and the main copy rules §3 govern this policy. The following terms block CI on the explicit approved paths in `scripts/forbidden-copy.json`, including matching-free sources and fresh built HTML. Matching is case-insensitive and whole-word, including inside negations. The legacy brand entry also covers domains containing that name. E10-03 extends the scan to the entire copy and content trees, Astro source and built HTML. E10-05 owns the separate repository-wide legacy-brand scan.

The built HTML scan checks the HTML source, decoded text and decoded customer-facing attributes such as `alt`, `aria-label` and the `value` captions of `submit`, `reset` and `button` inputs. It normalises whitespace, joins text across inline elements and matches each attribute value independently. Separate blocks and option labels form separate text runs.

| Never use | Replacement or action | Source |
|---|---|---|
| jackpot · win big · lucky · luck · roll · spin · bet · wager · odds · unbox · case opening · case battle · free spins · bonus drop · free money · big win · to the moon | Describe the draw or entry using the published rules | BG §4.4 and §4.5 |
| pot | prize pool | BG §4.4 |
| provably fair | audited draw | BG §4.4 |
| all-in | total cost | BG §4.4 |
| instant payout · instant payouts | Your early payout limit grows with every sale. | BG §4.4 |
| 0% fees · guaranteed profit · risk-free · investment · 100% safe | State the applicable fees and constraints | BG §4.1 and §4.4 |
| war god's weapon · vel = well | Omit the name story | BG §4.4 |
| valstara | Velskins | BG §2.4 and §2.5 |

E10-03 checks the context-dependent BG §4.4 entries during the claims audit; `scripts/forbidden-copy.json` does not list them, and CI does not block them (founder decision 2026-12-29, P-005). These cover undated or unsourced “cheapest” or “highest seller net”, the 97.71% figure pending Payop confirmation, “0% FX markup” as a general claim, cultural references beyond the explicit phrases, and “for life” for regular referrals. The pre-launch rules on early access, tiers, milestones, coupons, discounts and ambassadors also apply to copy.

## 5. Campaign wording

Use: prize, draw, entry, randomly selected, rules, eligible, published in advance, audited draw, community meter, prize pool (BG §4.5). Never: pot, jackpot, luck, odds, win big, provably fair.

## 6. Placeholders

A placeholder string for a founder input exists only as a registered stand-in (`AGENTS.md` §4, "Registered stand-ins"): clearly marked dummy text, marked `FOUNDER-INPUT P-NNN`, listed in `docs/open-questions.md` §6 and replaced before go-live. Otherwise a missing prize name, date, handle or legal text is a missing setting: the element is not rendered.
