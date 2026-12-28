-- E4-08: the Giveaway 1 entries for sharing on X and joining Discord
-- (PL-OQ-05, answered 2026-12-20). Each is one `giveaway_entry` row of its
-- own kind with no source edge, so the existing unique key on (member, kind,
-- source) allows one of each per member, and the draw snapshot carries them.
ALTER TABLE giveaway_entry
  DROP CONSTRAINT giveaway_entry_method_check,
  ADD CONSTRAINT giveaway_entry_method_check
    CHECK (method IN ('base', 'referral', 'x_share', 'discord_join')),
  ADD CONSTRAINT giveaway_entry_social_without_edge CHECK (
    method NOT IN ('x_share', 'discord_join') OR source_edge_id IS NULL
  );

ALTER TABLE giveaway_draw_snapshot_row
  DROP CONSTRAINT giveaway_draw_snapshot_row_method_check,
  ADD CONSTRAINT giveaway_draw_snapshot_row_method_check
    CHECK (method IN ('base', 'referral', 'x_share', 'discord_join'));

-- The member's record of each social entry: the canonical X post link, or
-- the Discord user and the time they joined the server when the code was
-- issued. One Discord user counts for one member only. The rows are kept for
-- membership and deleted at erasure (FOUNDER-INPUT P-036, PL-OQ-15 (d)).
CREATE TABLE giveaway_social_entry (
  subscriber_id uuid NOT NULL REFERENCES subscriber(id),
  kind text NOT NULL CHECK (kind IN ('x_share', 'discord_join')),
  x_post_url text CHECK (
    x_post_url ~ '^https://(x|twitter)\.com/[A-Za-z0-9_]{1,15}/status/[0-9]{1,20}$'
  ),
  discord_user_id text CHECK (discord_user_id ~ '^[0-9]{1,20}$'),
  discord_joined_at timestamptz,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (subscriber_id, kind),
  CONSTRAINT giveaway_social_entry_shape CHECK (
    (kind = 'x_share' AND x_post_url IS NOT NULL
      AND discord_user_id IS NULL AND discord_joined_at IS NULL)
    OR
    (kind = 'discord_join' AND x_post_url IS NULL
      AND discord_user_id IS NOT NULL AND discord_joined_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_giveaway_social_entry_discord_user
  ON giveaway_social_entry (discord_user_id)
  WHERE discord_user_id IS NOT NULL;

REVOKE ALL ON giveaway_social_entry FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON giveaway_social_entry TO velskins_app;

CREATE TRIGGER giveaway_social_entry_erasure_guard
  BEFORE INSERT ON giveaway_social_entry
  FOR EACH ROW EXECUTE FUNCTION reject_erasure_entry();

-- A one-time code the bot issued: only its hash, the Discord user, their
-- join time and the expiry. A new code replaces the user's earlier one; a
-- used code is deleted, and expired codes are deleted when a code is issued.
CREATE TABLE giveaway_discord_code (
  code_hash bytea PRIMARY KEY CHECK (octet_length(code_hash) = 32),
  discord_user_id text NOT NULL UNIQUE CHECK (discord_user_id ~ '^[0-9]{1,20}$'),
  discord_joined_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX idx_giveaway_discord_code_expires
  ON giveaway_discord_code (expires_at);

REVOKE ALL ON giveaway_discord_code FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON giveaway_discord_code TO velskins_app;

-- Erasure deletes the member's social-entry records (founder decision 9).
CREATE FUNCTION erase_giveaway_social_entries() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM giveaway_social_entry WHERE subscriber_id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER subscriber_giveaway_social_erasure
  AFTER UPDATE OF status ON subscriber
  FOR EACH ROW WHEN (NEW.status = 'erased' AND OLD.status IS DISTINCT FROM 'erased')
  EXECUTE FUNCTION erase_giveaway_social_entries();
