# AGENTS.md — `src/server/leaderboard`

Module rules. Spec: [`docs/modules/campaigns.md`](../../../docs/modules/campaigns.md).

1. Only verified members are ranked, by completed referrals (PL-OQ-07 option 1). The public name is the stored Steam profile name, or the anonymous handle while none is stored or `leaderboardShowsNames` says no (OQ-19, founder decision 2026-12-29, P-045).
2. The public response carries rank, public name and count only — never a SteamID64, e-mail or avatar URL from Steam.
3. Snapshots run every `leaderboard.snapshotMinutes`; pages read the snapshot, never live counts.
4. The leaderboard is not the referral competition: it carries no prize unless the settings say so.
