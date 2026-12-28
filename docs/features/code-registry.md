# Code flag registry

This transitional table records the defaults currently declared in code. The [feature registry](README.md) defines the Velskins target.

<!-- prettier-ignore -->
| Flag | Default | Feature | Notes |
|---|---|---|---|
| `signup.enabled` | off | `signup.md` | The kill switch. Off yields an honest paused message, never a broken form |
| `referral.enabled` | **off** | `referral.md` | Off stops new attribution; existing edges are untouched. Off, the landing signs no capture and shows no typed code, Steam sign-in carries no referral, the callback writes no edge and the Verified state shows no link (E4-05). Off, the landing's `#referrals` section shows its heading, subline and referral draw card but no referral-link card, and `/me` shows no link; no `CopyLink` island renders (E5-08) |
| `leaderboard.public` | **off** | `leaderboard.md` | Off until the founder turns it on (E4-12, as the [feature registry](README.md) registers it). Off, `/leaderboard` shows the paused card, the landing shows no leaderboard link and `GET /api/leaderboard` answers `unavailable`. **Off during a credibility incident** |
| `giveaway.open` | **off** | `giveaway.md` | **Stays off until the global rules page is published (ADR-026) and Resend's tier is upgraded** (Brevo's tier no longer gates it, founder 2026-12-12) |
| `member.dashboard` | **off** | `member-status.md` | Off, `/me` shows the member page unavailable and reads no member data, and `POST /api/me/marketing` and `POST /api/me/leave` answer `unavailable` and write nothing (E5-14). It stays off until the founder turns it on |
| `email.broadcast` | **off** | `email-campaign.md` | **Off until domain authentication is verified end to end.** Transactional mail is unaffected |
| `partners.enabled` | **off** | `partner-programme.md` | **The partner programme's incident lever** (E11.7-05). Off, `/partners/apply` says plainly that applications are paused and accepts no application or confirmation; `/r/{CODE}` redirects to `/`. Contract and reactivation commands still record their transitions, and the activation effects catch up automatically after reopening (E11.7-07). The partner dashboard is added by E11.7-09 |
| `partners.digest` | **off** | `partner-programme.md` | **The partner digest** (E11.7-13). Off, no digest is queued, and a digest already queued is not sent. It stays off until the founder turns it on; it also needs `partners.enabled` and `email.broadcast` on |
| `partners.announcements` | **off** | `partner-programme.md` | **Partner announcements** (E11.7-16). Off, the `partners announce` command refuses, nothing is queued, and an announcement already queued is not sent. It stays off until the founder turns it on; it also needs `partners.enabled` and `email.broadcast` on |
| `email.weekly_note` | **off** | `email-campaign.md` | **The founder note in the weekly update** (E11.8-03). Off, no weekly run records a note and the weekly update is exactly as it was before; dispatch reads it for every message, so while it is off messages carry no note, and switched back on within the same run, later messages carry the run's recorded note again. It stays off until the founder turns it on; the update itself also needs `email.broadcast` on |
| `comparison.enabled` | **off** | [Comparison](../modules/comparison.md) | Turn on only after verified competitor data is configured. Off shows Velskins fee targets alone |
| `auth.steam` | on | Steam sign-in (off = sign-in paused with an honest message) | E4-01 |
| `steam.profile` | off | Persona, avatar and limited-account checks | E4-03 |
| `email.launch_announcement` | off | The launch announcement send | E7-04 |
