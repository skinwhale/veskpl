# AGENTS.md — `src/server/leaderboard`

Module rules. Spec: [`docs/modules/campaigns.md`](../../../docs/modules/campaigns.md).

1. Only verified members are ranked; the ranking metric follows PL-OQ-07 and the public name OQ-19 (E4-12 is blocked until both are answered).
2. The public response carries rank, public name and count only — never a SteamID64, e-mail or avatar URL from Steam.
3. Snapshots run every `leaderboard.snapshotMinutes`; pages read the snapshot, never live counts.
4. The leaderboard is not the referral competition: it carries no prize unless the settings say so.
