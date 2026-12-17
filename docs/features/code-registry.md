# Code flag registry

This transitional table records the defaults currently declared in code. The [feature registry](README.md) defines the Velskins target.

<!-- prettier-ignore -->
| Flag | Default | Feature | Notes |
|---|---|---|---|
| `signup.enabled` | on | `signup.md` | The kill switch. Off yields an honest paused message, never a broken form |
| `referral.enabled` | on | `referral.md` | Off stops new attribution; existing edges are untouched |
| `leaderboard.public` | on | `leaderboard.md` | **Off during a credibility incident.** The weekly-email top-10 is the fallback surface |
| `giveaway.open` | **off** | `giveaway.md` | **Stays off until the global rules page is published (ADR-026) and Resend's tier is upgraded** (Brevo's tier no longer gates it, founder 2026-12-12) |
| `survey.enabled` | on | `survey.md` | Off skips the two questions on the verification success page |
| `member.dashboard` | on | `member-status.md` | Off falls back to the status summary in email only — this is cut-list item 3 |
| `email.broadcast` | **off** | `email-campaign.md` | **Off until domain authentication is verified end to end.** Transactional mail is unaffected |
| `partners.enabled` | on | `partner-programme.md` | **The partner programme's incident lever** (E11.7-05). Off, `/partners/apply` says plainly that applications are paused and accepts no application or confirmation; `/r/{CODE}` redirects to `/`. Contract and reactivation commands still record their transitions, and the activation effects catch up automatically after reopening (E11.7-07). The partner dashboard is added by E11.7-09 |
| `partners.digest` | **off** | `partner-programme.md` | **The partner digest** (E11.7-13). Off, no digest is queued, and a digest already queued is not sent. It stays off until the founder turns it on; it also needs `partners.enabled` and `email.broadcast` on |
| `partners.announcements` | **off** | `partner-programme.md` | **Partner announcements** (E11.7-16). Off, the `partners announce` command refuses, nothing is queued, and an announcement already queued is not sent. It stays off until the founder turns it on; it also needs `partners.enabled` and `email.broadcast` on |
| `trust_ledger.page` | **off** | `trust-ledger.md` | **The Trust Ledger page** (E11.8-01). Off, `/trust-ledger` answers `404` and `/sitemaps/trust-ledger.xml` lists nothing. The founder turns it on once the first entry is merged, and it then stays on; switching it off is for an incident only, such as a wrong figure in a published entry. The links to the page follow the committed entries, not the flag, so in that incident they stay and lead to `404` until a deploy removes them |
| `email.weekly_note` | **off** | `email-campaign.md` | **The founder note in the weekly update** (E11.8-03). Off, no weekly run records a note and the weekly update is exactly as it was before; dispatch reads it for every message, so while it is off messages carry no note, and switched back on within the same run, later messages carry the run's recorded note again. It stays off until the founder turns it on; the update itself also needs `email.broadcast` on |
| `email.referred_welcome_line` | **off** | `email-campaign.md` | **The referral reminder in the welcome email** (E11.8-04). Off, the welcome email is exactly as it was before. On, a member whose confirmed referral came from another member, not a partner, gets one line before their own referral link, naming no one. Rendering reads it for every message, so it takes effect without a deploy, also for welcome emails already queued. It stays off until the founder turns it on |
| `waitlist.age_13` | **off** | `signup.md` | E11.8-06 opens the waitlist at 13+, with 16+ marketing and a separate 18+ giveaway box. Off restores the 18+ signup form. Recorded admission policy and published rules still govern eligibility. The enable command requires the reviewed-wording setting owned by E11.8-07 |
| `site.languages` | **off** | `seo.md` | The language-layer switch (E11.10-04). Defaults off when the flag store cannot be read. Published languages are listed in `config/languages.json`, which starts empty |
