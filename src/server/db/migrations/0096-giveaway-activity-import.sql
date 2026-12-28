-- E8-03 (D-263 items 1 and 2): the activity-check import (OQ-18) and the
-- recorded outcome of a drawn winner's X post. Nothing from the marketplace
-- file is kept except which referral entries a person has to check: no
-- SteamID64, date or trade count.

-- One accepted import: the file's SHA-256 and its two counts, with the
-- person who imported it. Insert-only. The identity orders the imports, so
-- the latest one is unambiguous.
CREATE TABLE giveaway_activity_import (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  row_count integer NOT NULL CHECK (row_count BETWEEN 0 AND 100000),
  listed_count integer NOT NULL CHECK (listed_count >= 0),
  imported_by text NOT NULL CHECK (
    length(btrim(imported_by)) > 0 AND imported_by NOT LIKE 'system:%'
  ),
  imported_at timestamptz NOT NULL
);

-- The referral entries the latest import listed for a person to check.
CREATE TABLE giveaway_activity_list (
  entry_id uuid PRIMARY KEY REFERENCES giveaway_entry(id),
  import_id bigint NOT NULL REFERENCES giveaway_activity_import(id)
);

CREATE INDEX idx_giveaway_activity_list_import
  ON giveaway_activity_list (import_id);

-- An import and its list are written only before the activity check is
-- recorded and before a draw snapshot is committed, under the ledger lock
-- the snapshot and E4-09's review trigger take (0028, 0095).
CREATE FUNCTION validate_giveaway_activity_import() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(705, 5);
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'the activity-check list is never updated';
  END IF;
  -- Nested: NEW of an import row has no entry_id to resolve.
  IF TG_TABLE_NAME = 'giveaway_activity_list' AND TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM giveaway_entry
      WHERE id = NEW.entry_id AND method = 'referral'
    ) THEN
      RAISE EXCEPTION 'only a referral entry is listed for the activity check';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM giveaway_activity_check) THEN
    RAISE EXCEPTION 'the activity check is already recorded as done';
  END IF;
  IF EXISTS (
    SELECT 1 FROM giveaway_draw WHERE snapshot_committed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'a draw snapshot is already committed';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_activity_import_guard
  BEFORE INSERT ON giveaway_activity_import
  FOR EACH ROW EXECUTE FUNCTION validate_giveaway_activity_import();

CREATE TRIGGER giveaway_activity_import_insert_only
  BEFORE UPDATE OR DELETE ON giveaway_activity_import
  FOR EACH ROW EXECUTE FUNCTION reject_giveaway_decision_mutation();

CREATE TRIGGER giveaway_activity_list_guard
  BEFORE INSERT OR UPDATE OR DELETE ON giveaway_activity_list
  FOR EACH ROW EXECUTE FUNCTION validate_giveaway_activity_import();

-- A person's reading of a drawn winner's X post (PL-OQ-05), once per award,
-- recorded only while the award is notified or confirmed. Insert-only.
CREATE TABLE giveaway_x_post_check (
  award_id uuid PRIMARY KEY REFERENCES giveaway_award(id),
  outcome text NOT NULL CHECK (outcome IN ('passed', 'failed')),
  checked_by text NOT NULL CHECK (
    length(btrim(checked_by)) > 0 AND checked_by NOT LIKE 'system:%'
  ),
  checked_at timestamptz NOT NULL
);

CREATE FUNCTION validate_giveaway_x_post_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM giveaway_award
    WHERE id = NEW.award_id AND state IN ('notified', 'confirmed')
  ) THEN
    RAISE EXCEPTION 'the X post is checked only for a notified or confirmed award';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_x_post_check_award
  BEFORE INSERT ON giveaway_x_post_check
  FOR EACH ROW EXECUTE FUNCTION validate_giveaway_x_post_check();

CREATE TRIGGER giveaway_x_post_check_insert_only
  BEFORE UPDATE OR DELETE ON giveaway_x_post_check
  FOR EACH ROW EXECUTE FUNCTION reject_giveaway_decision_mutation();

REVOKE ALL ON giveaway_activity_import, giveaway_activity_list,
  giveaway_x_post_check FROM PUBLIC;
GRANT SELECT, INSERT ON giveaway_activity_import, giveaway_x_post_check
  TO velskins_app;
GRANT SELECT, INSERT, DELETE ON giveaway_activity_list TO velskins_app;
