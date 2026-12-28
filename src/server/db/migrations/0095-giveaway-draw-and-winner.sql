-- E4-09: the Giveaway 1 draw and winner process (founder decisions 4, 5 and
-- 7, OQ-18, PL-OQ-06; D-254 items 12 to 14, 20 and 21). It adds the record
-- that the activity check is done, a kept or excluded decision per referral
-- entry, the winner checks, the replacement of a failed winner by a new drand
-- draw, and the 37-day hold. The Valstara award flow (country of residence,
-- sanctions, the skill question, publicity permission, substitution and cash)
-- and its stored answers go.

-- Refuse, rewriting and deleting nothing, while a candidate was replaced for
-- a reason the Velskins process does not have (as 0090 did for `age`).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM giveaway_award_candidate WHERE reason IN ('sanctions', 'skill')
  ) THEN
    RAISE EXCEPTION 'giveaway_award_candidate holds a reason ''sanctions'' or ''skill'' row; E4-09 does not rewrite it';
  END IF;
END;
$$;

-- Insert-only records: no update or delete, for any role.
CREATE FUNCTION reject_giveaway_decision_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'giveaway decision records are insert-only';
END;
$$;

-- The activity check is done (OQ-18, decision 7): who completed it and when.
-- At most one row.
CREATE TABLE giveaway_activity_check (
  id uuid PRIMARY KEY,
  completed_by text NOT NULL CHECK (
    length(btrim(completed_by)) > 0 AND completed_by NOT LIKE 'system:%'
  ),
  completed_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX uq_giveaway_activity_check_once
  ON giveaway_activity_check ((TRUE));

CREATE TRIGGER giveaway_activity_check_insert_only
  BEFORE UPDATE OR DELETE ON giveaway_activity_check
  FOR EACH ROW EXECUTE FUNCTION reject_giveaway_decision_mutation();

-- A person's decision on one referral entry in the activity check (item 13):
-- kept or excluded, with a reason for an exclusion.
CREATE TABLE giveaway_entry_review (
  entry_id uuid PRIMARY KEY REFERENCES giveaway_entry(id),
  decision text NOT NULL CHECK (decision IN ('kept', 'excluded')),
  reviewed_by text NOT NULL CHECK (
    length(btrim(reviewed_by)) > 0 AND reviewed_by NOT LIKE 'system:%'
  ),
  reason text CHECK (reason IS NULL OR length(reason) <= 200),
  reviewed_at timestamptz NOT NULL,
  CONSTRAINT giveaway_entry_review_exclusion_reason CHECK (
    decision <> 'excluded' OR (reason IS NOT NULL AND length(btrim(reason)) > 0)
  )
);

CREATE FUNCTION validate_giveaway_entry_review() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Serialise with the draw snapshot (0028's ledger lock).
  PERFORM pg_advisory_xact_lock(705, 5);
  IF NOT EXISTS (
    SELECT 1 FROM giveaway_entry
    WHERE id = NEW.entry_id AND method = 'referral'
  ) THEN
    RAISE EXCEPTION 'only a referral entry is reviewed in the activity check';
  END IF;
  IF EXISTS (SELECT 1 FROM giveaway_activity_check) THEN
    RAISE EXCEPTION 'the activity check is already recorded as done';
  END IF;
  IF EXISTS (
    SELECT 1 FROM giveaway_draw WHERE snapshot_committed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'a draw snapshot is already committed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_entry_review_guard
  BEFORE INSERT ON giveaway_entry_review
  FOR EACH ROW EXECUTE FUNCTION validate_giveaway_entry_review();

CREATE TRIGGER giveaway_entry_review_insert_only
  BEFORE UPDATE OR DELETE ON giveaway_entry_review
  FOR EACH ROW EXECUTE FUNCTION reject_giveaway_decision_mutation();

-- The founder's check of a drawn winner (decision 5): identity, and from the
-- end of the hold on, whether the Steam account can receive the trade.
CREATE TABLE giveaway_winner_check (
  award_id uuid NOT NULL REFERENCES giveaway_award(id),
  check_kind text NOT NULL CHECK (check_kind IN ('identity', 'trade')),
  outcome text NOT NULL CHECK (outcome IN ('passed', 'failed')),
  checked_by text NOT NULL CHECK (
    length(btrim(checked_by)) > 0 AND checked_by NOT LIKE 'system:%'
  ),
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (award_id, check_kind)
);

CREATE TRIGGER giveaway_winner_check_insert_only
  BEFORE UPDATE OR DELETE ON giveaway_winner_check
  FOR EACH ROW EXECUTE FUNCTION reject_giveaway_decision_mutation();

-- A failed or lapsed winner is replaced by a new draw, never by a reserve
-- (item 14). The replacement names its actor; `system:award` only for the
-- deadline sweep and erasure.
ALTER TABLE giveaway_award_candidate
  DROP CONSTRAINT giveaway_award_candidate_reason_check,
  ADD CONSTRAINT giveaway_award_candidate_reason_check
    CHECK (reason IN ('identity', 'x_entry', 'discord_entry', 'trade', 'deadline', 'erasure')),
  ADD COLUMN replaced_by text;

-- Only the award flow replaced a candidate before (for its deadline or an
-- erasure), so it is the actor of any earlier replacement.
UPDATE giveaway_award_candidate SET replaced_by = 'system:award'
  WHERE outcome = 'replaced';

ALTER TABLE giveaway_award_candidate
  ADD CONSTRAINT giveaway_award_candidate_replaced_by CHECK (
    (outcome = 'replaced') = (replaced_by IS NOT NULL)
  ),
  ADD CONSTRAINT giveaway_award_candidate_replaced_actor CHECK (
    replaced_by IS NULL
    OR (length(btrim(replaced_by)) > 0 AND replaced_by NOT LIKE 'system:%')
    OR (replaced_by = 'system:award' AND reason IN ('deadline', 'erasure'))
  );

GRANT UPDATE (replaced_by) ON giveaway_award_candidate TO velskins_app;

-- The award as a skin: the Valstara checks, substitution and cash go, with
-- their stored answers.
DROP TRIGGER giveaway_award_offer_guard ON giveaway_award;
DROP FUNCTION protect_giveaway_award_offer();
DROP INDEX idx_giveaway_substitution_deadline;
ALTER TABLE giveaway_award
  DROP CONSTRAINT giveaway_award_confirmed_checks,
  DROP CONSTRAINT giveaway_award_substitution_state,
  DROP COLUMN country_of_residence,
  DROP COLUMN sanctions_passed,
  DROP COLUMN skill_passed,
  DROP COLUMN publicity_permission,
  DROP COLUMN substitution_state,
  DROP COLUMN substitution_offered_at,
  DROP COLUMN substitution_deadline_at,
  DROP COLUMN substitution,
  DROP COLUMN substitution_offer,
  -- FOUNDER-INPUT P-051: the published_at of the draw that picked the winner
  -- plus campaign.giveaway1.prizeHoldDays (item 21).
  ADD COLUMN hold_until timestamptz;

-- A confirmed (or delivered) award needs a passed identity check.
CREATE FUNCTION require_giveaway_identity_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state IN ('confirmed', 'delivered') AND NOT EXISTS (
    SELECT 1 FROM giveaway_winner_check
    WHERE award_id = NEW.id AND check_kind = 'identity' AND outcome = 'passed'
  ) THEN
    RAISE EXCEPTION 'a confirmed award requires a passed identity check';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_award_identity_checked
  BEFORE INSERT OR UPDATE ON giveaway_award
  FOR EACH ROW EXECUTE FUNCTION require_giveaway_identity_check();

-- The trade check is recorded only from the end of the hold on (item 21).
CREATE FUNCTION validate_giveaway_winner_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.check_kind = 'trade' AND NOT EXISTS (
    SELECT 1 FROM giveaway_award
    WHERE id = NEW.award_id AND hold_until IS NOT NULL
      AND NEW.checked_at >= hold_until
  ) THEN
    RAISE EXCEPTION 'the trade check is recorded only from the end of the hold';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_winner_check_hold
  BEFORE INSERT ON giveaway_winner_check
  FOR EACH ROW EXECUTE FUNCTION validate_giveaway_winner_check();

-- A replacement draw names the published draw it replaces (item 14).
ALTER TABLE giveaway_draw
  ADD COLUMN replaces_draw_id uuid REFERENCES giveaway_draw(id);

DROP INDEX uq_giveaway_draw_active;
-- At most one draw that is neither aborted nor published at a time.
CREATE UNIQUE INDEX uq_giveaway_draw_pending
  ON giveaway_draw ((TRUE)) WHERE state = 'pending';
-- At most one non-aborted first draw; every other draw replaces one.
CREATE UNIQUE INDEX uq_giveaway_draw_first
  ON giveaway_draw ((TRUE))
  WHERE state <> 'aborted' AND replaces_draw_id IS NULL;

GRANT INSERT (replaces_draw_id) ON TABLE giveaway_draw TO velskins_app;

CREATE FUNCTION validate_giveaway_draw_replacement() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.replaces_draw_id IS DISTINCT FROM OLD.replaces_draw_id THEN
      RAISE EXCEPTION 'the draw a replacement draw replaces is immutable';
    END IF;
  ELSIF NEW.replaces_draw_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM giveaway_draw
    WHERE id = NEW.replaces_draw_id AND state = 'published'
  ) THEN
    RAISE EXCEPTION 'a replacement draw replaces a published draw';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER giveaway_draw_replacement_guard
  BEFORE INSERT OR UPDATE ON giveaway_draw
  FOR EACH ROW EXECUTE FUNCTION validate_giveaway_draw_replacement();

REVOKE ALL ON giveaway_activity_check, giveaway_entry_review,
  giveaway_winner_check FROM PUBLIC;
GRANT SELECT, INSERT ON giveaway_activity_check, giveaway_entry_review,
  giveaway_winner_check TO velskins_app;

-- E-mail payloads carry the Velskins rules-version pattern (P-048).
ALTER TABLE email_send DROP CONSTRAINT email_send_payload_references_only;
ALTER TABLE email_send ADD CONSTRAINT email_send_payload_references_only CHECK (
  jsonb_typeof(payload) = 'object'
  AND payload - 'token_id' - 'award_id' - 'tier' - 'status_token_id' - 'rules_version' - 'snapshot_id' - 'period' - 'announcement_id' = '{}'::jsonb
  AND (NOT payload ? 'token_id' OR (jsonb_typeof(payload->'token_id') = 'string' AND payload->>'token_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  AND (NOT payload ? 'award_id' OR (jsonb_typeof(payload->'award_id') = 'string' AND payload->>'award_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  AND (NOT payload ? 'status_token_id' OR (jsonb_typeof(payload->'status_token_id') = 'string' AND payload->>'status_token_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  AND (NOT payload ? 'snapshot_id' OR (jsonb_typeof(payload->'snapshot_id') = 'string' AND payload->>'snapshot_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  AND (NOT payload ? 'rules_version' OR (jsonb_typeof(payload->'rules_version') = 'string' AND payload->>'rules_version' ~ '^VS-GW1-[0-9]{8}-r[1-9][0-9]*$'))
  AND (NOT payload ? 'tier' OR (jsonb_typeof(payload->'tier') = 'number' AND (payload->>'tier') ~ '^[0-9]+$'))
  AND (NOT payload ? 'period' OR (jsonb_typeof(payload->'period') = 'string' AND (
    payload->>'period' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    OR payload->>'period' ~ '^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$')))
  AND (NOT payload ? 'announcement_id' OR (jsonb_typeof(payload->'announcement_id') = 'string'
    AND length(payload->>'announcement_id') <= 80
    AND payload->>'announcement_id' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]+(-[a-z0-9]+)*$'))
);
