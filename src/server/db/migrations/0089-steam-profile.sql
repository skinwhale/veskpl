-- E4-03: the member's Steam profile (persona, avatar, ban flags) and the
-- limited-account result fixed at joining (founder decisions 1 to 5 and 10,
-- 2026-12-19 and 2026-12-27). Only a Steam member carries these columns.
-- `steam_limited` is written once at joining and changes only from true to
-- false, through the member's own re-check, which stamps
-- `steam_rechecked_at`. Erasure clears every column.
ALTER TABLE subscriber
  ADD COLUMN steam_persona text CHECK (char_length(steam_persona) BETWEEN 1 AND 128),
  ADD COLUMN steam_avatar_ref text CHECK (steam_avatar_ref ~ '^[0-9a-f]{40}$'),
  ADD COLUMN steam_bans jsonb CHECK (jsonb_typeof(steam_bans) = 'object'),
  ADD COLUMN steam_limited boolean,
  ADD COLUMN steam_limited_ack_at timestamptz,
  ADD COLUMN steam_checked_at timestamptz,
  ADD COLUMN steam_rechecked_at timestamptz,
  ADD CONSTRAINT subscriber_steam_profile_member CHECK (
    steam_id64 IS NOT NULL OR (
      steam_persona IS NULL AND steam_avatar_ref IS NULL AND steam_bans IS NULL
      AND steam_limited IS NULL AND steam_limited_ack_at IS NULL
      AND steam_checked_at IS NULL AND steam_rechecked_at IS NULL
    )
  ),
  ADD CONSTRAINT subscriber_steam_limited_ack CHECK (
    steam_limited_ack_at IS NULL OR steam_limited IS NOT NULL
  ),
  ADD CONSTRAINT subscriber_steam_rechecked CHECK (
    steam_rechecked_at IS NULL OR steam_limited = false
  );

CREATE INDEX subscriber_steam_avatar_ref ON subscriber (steam_avatar_ref)
  WHERE steam_avatar_ref IS NOT NULL;

CREATE FUNCTION protect_subscriber_steam_profile() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'erased' THEN
    NEW.steam_persona := NULL;
    NEW.steam_avatar_ref := NULL;
    NEW.steam_bans := NULL;
    NEW.steam_limited := NULL;
    NEW.steam_limited_ack_at := NULL;
    NEW.steam_checked_at := NULL;
    NEW.steam_rechecked_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.steam_limited IS DISTINCT FROM OLD.steam_limited AND NOT (
    OLD.steam_limited IS TRUE AND NEW.steam_limited IS FALSE
    AND NEW.steam_rechecked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'subscriber.steam_limited changes only through the re-check';
  END IF;
  IF NEW.steam_limited_ack_at IS DISTINCT FROM OLD.steam_limited_ack_at THEN
    RAISE EXCEPTION 'subscriber.steam_limited_ack_at is write-once';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscriber_steam_profile BEFORE UPDATE ON subscriber
  FOR EACH ROW EXECUTE FUNCTION protect_subscriber_steam_profile();

GRANT INSERT (steam_persona, steam_avatar_ref, steam_bans, steam_limited,
  steam_limited_ack_at, steam_checked_at) ON subscriber TO velskins_app;
GRANT UPDATE (steam_persona, steam_avatar_ref, steam_bans, steam_limited,
  steam_checked_at, steam_rechecked_at) ON subscriber TO velskins_app;

-- The member's avatar, fetched from Steam once per hash and served from the
-- origin to its owner's session only (decision 10). A row lives only while a
-- current member holds its hash: leaving, erasure and a changed avatar
-- delete it.
CREATE TABLE steam_avatar (
  avatar_hash text PRIMARY KEY CHECK (avatar_hash ~ '^[0-9a-f]{40}$'),
  image bytea NOT NULL CHECK (
    octet_length(image) BETWEEN 4 AND 131072
    AND substring(image FROM 1 FOR 3) = '\xffd8ff'::bytea
  ),
  fetched_at timestamptz NOT NULL
);
REVOKE ALL ON steam_avatar FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON steam_avatar TO velskins_app;

CREATE FUNCTION release_steam_avatar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.steam_avatar_ref IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE'
    AND NEW.steam_avatar_ref IS NOT DISTINCT FROM OLD.steam_avatar_ref
    AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  DELETE FROM steam_avatar a WHERE a.avatar_hash = OLD.steam_avatar_ref
    AND NOT EXISTS (
      SELECT 1 FROM subscriber s
      WHERE s.steam_avatar_ref = OLD.steam_avatar_ref
        AND s.status NOT IN ('unsubscribed', 'erasure_pending', 'erased')
    );
  RETURN NULL;
END;
$$;
CREATE TRIGGER subscriber_steam_avatar_release
  AFTER UPDATE OF steam_avatar_ref, status OR DELETE ON subscriber
  FOR EACH ROW EXECUTE FUNCTION release_steam_avatar();
