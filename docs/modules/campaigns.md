# Module: campaigns (leaderboard, referral competition and its draw)

Status: authoritative for the target; PL-OQ-07, PL-OQ-08 and OQ-15 answered 2026-12-20; the public name waits on OQ-19. Tickets E4-12, E5-08, E5-09.

## What this site does

- **Referral competition** (PL-OQ-08, answered 2026-12-20): announces the top-10 ladder from `campaign.competition.prizes`. 1st place (an AWP | Dragon Lore (FN), about $10,000) goes to the referrer whose referred users generate the most net fee revenue; 2nd (an item, about $5,000), 3rd (an item, about $2,500) and 4th–10th ($300 on-site balance each) are drawn, with 1 entry per $10 of net fee revenue. BP §8.4's Giveaway 2 is this draw. On-site balance buys items and is never withdrawn. All in USD (OQ-15). It states that joining the waitlist does not enter the competition, and shows the 37-day hold. The competition starts when the pre-launch campaign opens to the public, so referrals made now count; net fee revenue is counted from the marketplace launch in July 2027, and the competition ends when that revenue reaches the prizes' value at that time. One prize per referrer: the 1st-place winner is left out of the draw, and a referrer drawn twice is skipped (PL-OQ-08). The meter and the draw run on the main platform after launch (TD §15).
- **Leaderboard** (PL-OQ-07 option 1, answered 2026-12-20): before launch, ranks completed referrals with no prize attached, showing the public name per OQ-19. Snapshots every `leaderboard.snapshotMinutes`; only verified members count.

## Invariants

1. Nothing ranks an unverified member.
2. The public response carries rank, public name and count only.
3. No prize, value or name is shown that is not in the settings.
