# AGENTS.md — `src/server/giveaway`

Module rules. Spec: [`docs/modules/giveaway.md`](../../../docs/modules/giveaway.md), ADR-008. Human review required.

1. Entries only for verified members with a non-limited Steam account; kinds `join`, `referral`, `x_share`, `discord_join`; values and caps from `campaign.giveaway1.entries.*`, never literals.
2. Idempotent per (member, kind, source); never above the cap under concurrency.
3. Every entry stamps the rules version and hash; rules never change after publication — a change is a new version.
4. The draw is reproducible from its seed round and snapshot hash; publish nothing that does not reproduce.
5. No code path sets `disqualified` without a recorded human actor.
6. No Instagram, TikTok or YouTube entries (BG §7.4). No prize, value or date that is not in the settings.
