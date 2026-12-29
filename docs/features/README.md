# Flag registry

Status: authoritative. Flags live in `src/server/flags/registry.ts` (copied mechanism: database-stored, code-level fail-safe default, audited changes). Every feature sits behind its flag and its flag-off path is tested. Settings (values) are in [`../config/settings-registry.md`](../config/settings-registry.md); flags only switch features on and off.

## Velskins flags

| Flag | Default | Controls | Ticket |
|---|---|---|---|
| `signup.enabled` | off | The e-mail step (joining) | E4-02 |
| `referral.enabled` | off | Referral capture, links and counts | E4-04, E4-05, E5-08 |
| `leaderboard.public` | off | Public leaderboard | E4-12 |
| `giveaway.visible` | off | Every public mention of Giveaway 1 (off = hidden, [how it works and how to show it again](../modules/giveaway.md#hidden-giveaway)) | Founder decision 2026-12-29 |
| `giveaway.open` | off | Giveaway 1 entries (on only once the rules are published) | E4-07 |
| `member.dashboard` | off | `/me` | E5-14 |
| `email.broadcast` | off | Broadcast sending (weekly update) | E7-01, E7-03 |
| `partners.enabled` | off | Partner application and dashboard | E4-06 |
| `partners.digest` | off | Partner digest e-mail | E7-05 |
| `partners.announcements` | off | Partner announcements | E7-05 |
| `email.weekly_note` | off | Founder note in the weekly update | E7-03 |
| `comparison.enabled` | off | Competitor panel (on only with verified data, PL-OQ-10) | E4-11 |
| `auth.steam` | on | Steam sign-in (off = sign-in paused with an honest message; the shell header hides its Sign in form on server-rendered pages, E5-01) | E4-01 |
| `steam.profile` | off | Persona, avatar and limited-account checks | E4-03 |
| `email.launch_announcement` | off | The launch announcement send | E7-04 |
| `giveaway.social_entries` | off | The X entry (E4-13 removed the Discord entry) | E4-08, E4-13 |
| `payout.figures` | off | Every figure that lands in the bank: the hero's What you keep card and the comparison section (off = the hero renders without the card, its text column in place; the comparison section is not rendered and the menu and footer show no Fees link). On only once the payment provider's confirmation of the withdrawal fee is recorded under P-009 (OQ-04); the E10-06 runbook turns it on | E5-18 |

## Removed flags

Price-page, price-comparison and landing-offer flags (E2-01) · Trust Ledger page flag (E2-02, removed from the code registry) · `email.referred_welcome_line` (removed from the code registry in E2-03) · `survey.enabled` (removed from the code registry in E2-06) · `site.languages` (removed in E2-07 after PL-OQ-04 settled on English only) · `waitlist.age_13` (removed from the code registry in E2-05 with the copied age mechanics after PL-OQ-13 settled on no age question). Flag lookups use the registered keys and fall back to their code defaults when the store fails. After validating configuration, the boot command checks once for stored keys outside the registry. It reads at most 100 keys and marks a list of 100 as cut short. It names only keys matching the flag key format and gives a count for other keys. A store failure or five-second deadline produces a notice without database details. Stored rows are retained.
