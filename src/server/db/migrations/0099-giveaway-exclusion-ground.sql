-- E8-04: an excluded referral entry names its ground, from a closed list.
-- A friend who never traded is never a ground (PL-OQ-06, amended
-- 2026-12-29): the activity list only starts a person's check.
--
-- Refuse first, changing nothing, while any exclusion exists: no ground may
-- be invented for an old exclusion (AGENTS.md §2 rule 4), and the table is
-- insert-only (D-269 item 3).
LOCK TABLE giveaway_entry_review IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM giveaway_entry_review WHERE decision = 'excluded'
  ) THEN
    RAISE EXCEPTION 'E8-04 does not add the exclusion ground while giveaway_entry_review holds an excluded decision';
  END IF;
END;
$$;

-- FOUNDER-INPUT P-057: the grounds. The rules (P-012) must name the same.
-- Only an exclusion carries a ground, and every exclusion carries one
-- (D-269 item 2). The exclusion-reason check stays.
ALTER TABLE giveaway_entry_review
  ADD COLUMN ground text,
  ADD CONSTRAINT giveaway_entry_review_ground CHECK (
    ground IS NULL
    OR ground IN ('self_referral', 'duplicate_identity', 'fake_account')
  ),
  ADD CONSTRAINT giveaway_entry_review_exclusion_ground CHECK (
    (decision = 'excluded') = (ground IS NOT NULL)
  );
