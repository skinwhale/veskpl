# Flag registry

The [transitional code registry](code-registry.md) records the current code defaults.

Status: authoritative. Flags live in `src/server/flags/registry.ts` (copied mechanism: database-stored, code-level fail-safe default, audited changes). Every feature sits behind its flag and its flag-off path is tested. Settings (values) are in [`../config/settings-registry.md`](../config/settings-registry.md); flags only switch features on and off.

## Velskins flags

| Flag | Default | Controls | Ticket |
|---|---|---|---|
| `signup.enabled` | off | The e-mail step (joining) | E4-02 |
| `auth.steam` | on | Steam sign-in (off = sign-in paused with an honest message) | E4-01 |
| `steam.profile` | off | Persona, avatar and limited-account checks | E4-03 |
| `referral.enabled` | off | Referral capture, links and counts | E4-04, E4-05 |
| `member.dashboard` | off | `/me` | E5-14 |
| `partners.enabled` | off | Partner application and dashboard | E4-06 |
| `partners.digest` | off | Partner digest e-mail | E7-05 |
| `partners.announcements` | off | Partner announcements | E7-05 |
| `giveaway.open` | off | Giveaway 1 entries (on only once the rules are published) | E4-07 |
| `giveaway.social_entries` | off | X and Discord entries | E4-08 |
| `leaderboard.public` | off | Public leaderboard | E4-12 |
| `comparison.enabled` | off | Competitor panel (on only with verified data, PL-OQ-10) | E4-11 |
| `email.broadcast` | off | Broadcast sending (weekly update) | E7-01, E7-03 |
| `email.weekly_note` | off | Founder note in the weekly update | E7-03 |
| `email.launch_announcement` | off | The launch announcement send | E7-04 |
| `waitlist.age_13` | removed by E2-05 | Copied age mechanics; PL-OQ-13 answered no age question (2026-12-20), so E2-05 deletes the flag with them | E2-05 |
| `site.languages` | removed by E2-07 | Copied language layer; PL-OQ-04 answered English only (2026-12-20), so E2-07 deletes the flag with the layer | E2-07 |

## Removed flags

Price-page, price-comparison and landing-offer flags (E2-01) · Trust Ledger page flag (E2-02, removed from the code registry) · `email.referred_welcome_line` (removed from the code registry in E2-03) · `survey.enabled` (removed from the code registry in E2-06). Flag lookups use the registered keys and fall back to their code defaults when the store fails. After validating configuration, the boot command checks once for stored keys outside the registry. It reads at most 100 keys and marks a list of 100 as cut short. It names only keys matching the flag key format and gives a count for other keys. A store failure or five-second deadline produces a notice without database details. Stored rows are retained.
