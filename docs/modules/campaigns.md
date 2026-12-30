# Module: campaigns (leaderboard, referral competition)

Status: authoritative for the target; PL-OQ-07, PL-OQ-08 and OQ-15 answered 2026-12-20; OQ-19 answered 2026-12-27. Tickets E4-12, E5-08, E5-09.

## What this site does

- **Referral competition** (PL-OQ-08, amended 2026-12-29): announces the top-10 ladder from `campaign.competition.prizes`: 1st an AWP | Dragon Lore (FN), about $10,000; 2nd an item, about $5,000; 3rd an item, about $2,500; 4th–10th $300 of on-site balance each. **All ten places are ranked by the net fee revenue that the referrer's referred users generate. Nothing is drawn, and Giveaway 2 no longer exists.** On-site balance buys items and is never withdrawn. All in USD (OQ-15). It states that joining the waitlist does not enter the competition, and shows the 37-day hold. It starts at the marketplace launch in July 2027 and ends for all places three months later (`campaign.competition.durationMonths`); net fee revenue is counted from launch. When two referrers are level, the one who reached the amount first ranks higher. Until its rules are published, the site says it is planned, not started. One prize per referrer. The ranking runs on the main platform after launch (TD §15).
- **Leaderboard** (PL-OQ-07 option 1, answered 2026-12-20): before launch, ranks completed referrals with no prize attached, showing the Steam profile name (OQ-19). Snapshots every `leaderboard.snapshotMinutes`; only verified members count.

## The leaderboard as built (E4-12)

- **One public board: the member ranking.** It ranks verified members (`isVerifiedMember`, no open fraud flag) by `subscriber.confirmed_referrals`, ties by verification time, then id (`src/server/db/ranking.ts`). Every partner edge names the partner's linked Steam member as referrer (E4-06), so a partner is ranked once, under that member's row; a partner not linked to a verified member is not ranked, and the application's contact row never is. The partner-only ranking (`partner_leaderboard_snapshot`, `partner_leaderboard_rank`, `src/server/db/partner-leaderboard.ts`) stays as what the partner dashboard and the partner digest read; it is not public. Giveaway 1 entries play no part: the ranking by entries was removed with Valstara's ranking rules.
- **The snapshot.** The maintenance worker refreshes it every `leaderboard.snapshotMinutes` (15) and keeps the top `leaderboard.publicRows` (1 to 10; boot refuses more, because `valid_leaderboard_entries` caps a stored snapshot at 10 rows). Each stored row holds `rank`, `confirmed_referrals`, the anonymous `display_handle` (always, because erasure and the data-request export find a person's rows by it) and, when a Steam name is stored and may be shown, `public_name` beside it (1 to 128 characters, as `subscriber.steam_persona`). A name that changed on Steam shows in the first snapshot after E4-03's refresh stored it; a published snapshot keeps the name it was taken with.
- **The public response** (`GET /api/leaderboard`): each entry is `rank`, `confirmed_referrals` and exactly one of `public_name` (the stored Steam name) or `display_handle` (when no name is stored, or while names are not shown). It never carries a SteamID64, e-mail, avatar or referral code. The `Leaderboard` island draws a named row as plain text in a `<bdi>`, so right-to-left characters cannot reorder it; an anonymous row is drawn as before.
- **While `steam.profile` is off, no Steam name is stored or served (founder decision 2026-12-29, P-045, OQ-19).** `leaderboardShowsNames` in `src/server/leaderboard/public-name.ts` is the one place that decides it, and both the snapshot refresh and the route ask it: off, a snapshot stores no name, and the route serves every entry by its `display_handle` even if the served snapshot holds names. Names already stored do not show while the feature is off.
- **`leaderboard.public`** is off by default. Off, `/leaderboard` shows the paused card, the landing shows no leaderboard link, and the route answers `unavailable` without reading the snapshot, so no name is served.

## Invariants

1. Nothing ranks an unverified member.
2. The public response carries rank, one public name (the Steam name or the anonymous handle) and count only.
3. No prize, value or name is shown that is not in the settings.
