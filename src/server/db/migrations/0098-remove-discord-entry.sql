-- E4-13: joining the Discord earns no Giveaway 1 entry, and a winner need not
-- be a Discord member (PL-OQ-06, amended 2026-12-29). The X entry stays.
--
-- Refuse first, changing nothing, while any Discord entry, recorded draw
-- snapshot row or award record exists, so none is lost silently (D-268
-- item 4, AGENTS.md §3 rule 7). The code table holds no entry and no member
-- link, so it is dropped with any codes still in it.
DO $$
DECLARE
  found text[] := ARRAY[]::text[];
BEGIN
  IF EXISTS (SELECT 1 FROM giveaway_entry WHERE method = 'discord_join') THEN
    found := found || 'giveaway_entry holds a discord_join entry'::text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM giveaway_social_entry WHERE kind = 'discord_join'
  ) THEN
    found := found || 'giveaway_social_entry holds a discord_join record'::text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM giveaway_draw_snapshot_row WHERE method = 'discord_join'
  ) THEN
    found := found
      || 'giveaway_draw_snapshot_row holds a discord_join snapshot row'::text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM giveaway_award_candidate WHERE reason = 'discord_entry'
  ) THEN
    found := found
      || 'giveaway_award_candidate holds a discord_entry replacement'::text;
  END IF;
  IF cardinality(found) > 0 THEN
    RAISE EXCEPTION 'E4-13 does not remove the Discord entry while %',
      array_to_string(found, '; ');
  END IF;
END;
$$;

-- The bot's one-time codes, with their expiry index.
DROP TABLE giveaway_discord_code;

-- The member's record keeps only the X post link.
DROP INDEX uq_giveaway_social_entry_discord_user;

ALTER TABLE giveaway_social_entry
  DROP CONSTRAINT giveaway_social_entry_shape,
  DROP CONSTRAINT giveaway_social_entry_kind_check,
  DROP COLUMN discord_user_id,
  DROP COLUMN discord_joined_at,
  ADD CONSTRAINT giveaway_social_entry_kind_check CHECK (kind = 'x_share'),
  ADD CONSTRAINT giveaway_social_entry_shape CHECK (x_post_url IS NOT NULL);

ALTER TABLE giveaway_entry
  DROP CONSTRAINT giveaway_entry_method_check,
  DROP CONSTRAINT giveaway_entry_social_without_edge,
  ADD CONSTRAINT giveaway_entry_method_check
    CHECK (method IN ('base', 'referral', 'x_share')),
  ADD CONSTRAINT giveaway_entry_social_without_edge CHECK (
    method <> 'x_share' OR source_edge_id IS NULL
  );

ALTER TABLE giveaway_draw_snapshot_row
  DROP CONSTRAINT giveaway_draw_snapshot_row_method_check,
  ADD CONSTRAINT giveaway_draw_snapshot_row_method_check
    CHECK (method IN ('base', 'referral', 'x_share'));

-- A winner is no longer replaced for a fake Discord entry.
ALTER TABLE giveaway_award_candidate
  DROP CONSTRAINT giveaway_award_candidate_reason_check,
  ADD CONSTRAINT giveaway_award_candidate_reason_check
    CHECK (reason IN ('identity', 'x_entry', 'trade', 'deadline', 'erasure'));
