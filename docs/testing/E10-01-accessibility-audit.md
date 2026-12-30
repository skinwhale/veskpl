# E10-01 — Accessibility audit

On 2026-12-30 UTC, the audit used the built Astro site, disposable PostgreSQL
databases, the repository's pinned Playwright Chromium image and axe-core
4.10.3. The standard is WCAG 2.2 AA, as specified in
[design spec §3.5](../design/design-spec.md#35-accessibility).

## Automated route scan

[The route suite](../../test/a11y-routes.test.mjs) derives its route list
from the Astro pages and expands each published rules revision. It tests
320, 360, 390, 768, 1024, 1280, 1440 and 1920 CSS px with each system colour
scheme. Each case checks the requested path, the HTTP status and the main
landmark before running axe. The 404 and 500 cases use the built error
documents and their build assets.

The inventory has 18 HTML routes.

| Surface | Routes |
| --- | --- |
| Landing and competition | `/`, `/leaderboard` |
| Membership and data requests | `/me`, `/verify`, `/unsubscribe`, `/dsr` |
| Giveaway | `/giveaway/award`, `/giveaway/draw`, `/giveaway/rules`, `/giveaway/rules/VS-GW1-20261228-r1` |
| Partners | `/partners`, `/partners/apply`, `/partners/signup`, `/partners/dashboard` |
| Legal and error documents | `/privacy`, `/terms`, `/404`, `/500` |

API responses, downloads, redirects and machine-readable routes are outside
the HTML inventory. Token and session routes render their direct-visit
views in this matrix. The [existing accessibility suite](../../test/accessibility.test.mjs)
covers the signed-in member, token-backed partner signup and dashboard,
and the signup and verification transitions.

The scanner enables feature surfaces in its disposable database and uses
isolated launch and comparison settings. It checks that the countdown,
comparison and JoinBlock render on the landing page and waits for a
verified fixture member's leaderboard row on both placements. All 288 scans
reported zero axe violations. A planted button with no name exercises the
same axe runner and reports
`button-name`. The [mock-up value scan](../../test/qa-gate-3-mock-up-values.test.mjs)
also passed both cases, including its planted sample.

```sh
npm run test:changed -- test/a11y-routes.test.mjs
```

## Keyboard walkthrough

The walkthrough used Chromium with the same local feature surfaces enabled.
The interaction pass used 390, 768 and 1440 px. The tab-order and focus
inspection also used 320 and 1024 px.

| Check | Result |
| --- | --- |
| Skip link | Enter moved the fragment to `#main`. The next Tab reached a control in main content at all three interaction widths. |
| Compact menu | At 390 and 768 px, Enter opened the named modal. Tab and Shift+Tab stayed inside. Escape dismissed it and restored focus to Menu. Desktop navigation was visible at 1440 px. |
| JoinBlock Steam button | Tab reached the named button and showed the rose focus outline at all five widths. |
| Comparison | Tab reached the preset and labelled Sale price field. Enter operated the preset, and submitting an invalid price exposed the field's error. |
| FAQ | Tab reached the summaries with the rose focus outline at all five widths. Space opened and closed the first answer at the three interaction widths. |
| Closing Steam button | Tab reached the named button and showed the rose focus outline at all five widths. |
| E9-02 legacy `#rewards` leaderboard link | The current landing build had no such tab stop. The competition's leaderboard table and the separate `/leaderboard` route were checked directly. |
| Direct-visit tab sweep | Across all 18 routes at 390 and 1440 px, the skip link was the first stop. Each focused control's centre was unobstructed. Tab left the page after the last stop. |
| Focus order and visibility | The signed-out landing pass reached the footer and exited the page's tab order at all five widths. Each focused control had an unobstructed centre and a focus indicator in the recorded pass. At some widths a focused FAQ summary or closing button sat flush with the lower viewport edge, which can clip the far edge of its outline. |

## Screen-reader spot checks

Orca 46.1 ran against headed Chromium at 390 px. Its braille monitor
captured the screen reader's output while navigating with the keyboard.
Chromium's accessibility tree was inspected alongside that output.
The launch time, comparison data and leaderboard member belonged to the
disposable fixture. Speech output stalled in the container, so the
screen-reader results below use the braille monitor.

| Surface | Orca result | Chromium accessibility tree |
| --- | --- | --- |
| JoinBlock | The referral disclosure reported collapsed, changed to expanded on Space and exposed the “Referral code” field on Tab. | The “Sign in with Steam” button, Steam safety text, URL line and referral disclosure appeared in reading order. |
| Countdown | Browse navigation surfaced “Launching on July 15, 2027 at 12:00 UTC” as one static line. | The time element exposed the same date and UTC time. The ticking values were absent and the countdown contained no live region. |
| Comparison | Orca identified the selected preset as a toggle button, read the “Sale price” label and value, and presented the whole-price error after submitting an invalid price. | The region exposed the pressed preset and labelled field. The error appeared in a polite region associated with the field by `aria-describedby`. |
| Leaderboard | Orca found a table with two rows and three columns. Browse navigation read the rank header, rank, fixture member name, referral count and update time. | The three column headers, member row header and numeric data cells had their expected roles. |

## Findings

- At 320, 390 or 768 px, the bottom of some FAQ focus outlines met the
  viewport edge. The closing Steam button did the same at 390 px. The
  controls remained visible and operable. The affected sections are owned
  by E5-12 and E5-13.
