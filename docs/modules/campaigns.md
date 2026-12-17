# Module: campaigns (leaderboard, Giveaway 2, referral competition)

Status: authoritative for the target; blocked parts per PL-OQ-07, PL-OQ-08, OQ-15, OQ-19. Tickets E4-12, E5-08, E5-09.

## What this site does

- **Giveaway 2:** announces the prize (image chosen by the founder), the funding rule (100 % of net fee revenue from referred users after launch; $10 of net fee revenue = 1 entry, currency per OQ-15) and the rules link. The community meter runs on the main platform after launch (TD §15).
- **Referral competition:** announces the top-10 prize ladder from `campaign.competition.prizes`, the 37-day hold and identity verification, and states that joining the waitlist does not enter the competition. BP §8.4: the competition starts after Giveaway 2 and is ranked by net fee revenue — on the main platform.
- **Leaderboard:** before launch, ranks what PL-OQ-07 decides (recommended: completed referrals, no prize attached), showing the public name per OQ-19. Snapshots every `leaderboard.snapshotMinutes`; only verified members count.

## Invariants

1. Nothing ranks an unverified member.
2. The public response carries rank, public name and count only.
3. No prize, value or name is shown that is not in the settings.
