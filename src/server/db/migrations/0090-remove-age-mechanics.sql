-- E2-05: PL-OQ-13 (answered 2026-12-20) settles that the site asks no age
-- question anywhere; Steam's own age requirement applies. This drops the age
-- columns and constraints the copied migrations added: the admission policy
-- and the 18+ giveaway box (0074, 0075, 0086), the winner's age confirmation
-- (0032) and the partner application's age box (0062, 0063, 0081). Age
-- answers already stored go with the columns. Every multi-column check that
-- named a dropped column is re-created without it and is otherwise unchanged.

-- Founder decision item 4 (2026-12-27): refuse, rewriting and deleting
-- nothing, while any candidate was replaced for its age answer.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM giveaway_award_candidate WHERE reason = 'age') THEN
    RAISE EXCEPTION 'giveaway_award_candidate holds a reason ''age'' row; E2-05 does not rewrite it';
  END IF;
END;
$$;

ALTER TABLE giveaway_award_candidate
  DROP CONSTRAINT giveaway_award_candidate_reason_check,
  ADD CONSTRAINT giveaway_award_candidate_reason_check
    CHECK (reason IN ('sanctions','skill','deadline','erasure'));

-- The admission policy and the giveaway box (0074, 0075, 0086).
DROP TRIGGER subscriber_age_admission_write_once ON subscriber;
DROP FUNCTION preserve_subscriber_age_admission();
ALTER TABLE subscriber
  DROP CONSTRAINT subscriber_admission_age_policy_shape,
  DROP CONSTRAINT subscriber_giveaway_opt_in_complete,
  DROP CONSTRAINT subscriber_giveaway_opt_in_source,
  DROP CONSTRAINT subscriber_giveaway_opt_in_requires_signup,
  DROP COLUMN admission_age_policy,
  DROP COLUMN giveaway_opt_in_at,
  DROP COLUMN giveaway_opt_in_source;

-- The winner's age confirmation (0032).
ALTER TABLE giveaway_award
  DROP CONSTRAINT giveaway_award_confirmed_checks,
  DROP COLUMN age_confirmed,
  ADD CONSTRAINT giveaway_award_confirmed_checks CHECK (
    state NOT IN ('confirmed', 'delivered') OR
    (country_of_residence IS NOT NULL
      AND sanctions_passed IS TRUE
      AND (country_of_residence <> 'CA' OR skill_passed IS TRUE))
  );

-- The partner application's age box (0062, 0081).
ALTER TABLE partner
  DROP CONSTRAINT partner_required_fields,
  DROP CONSTRAINT partner_purged_fields,
  DROP COLUMN age_confirmed,
  ADD CONSTRAINT partner_required_fields CHECK (
    personal_data_purged_at IS NOT NULL OR (
      subscriber_id IS NOT NULL
      AND full_name IS NOT NULL
      AND country_of_residence IS NOT NULL
      AND channels IS NOT NULL
      AND handles IS NOT NULL
      AND audience_size IS NOT NULL
      AND promotion_plan IS NOT NULL
      AND requested_code IS NOT NULL
      AND programme_terms_agreed
    )
  ),
  ADD CONSTRAINT partner_purged_fields CHECK (
    personal_data_purged_at IS NULL OR (
      subscriber_id IS NULL
      AND full_name IS NULL
      AND country_of_residence IS NULL
      AND channels IS NULL
      AND handles IS NULL
      AND audience_size IS NULL
      AND promotion_plan IS NULL
      AND requested_code IS NULL
      AND company_name IS NULL
      AND programme_terms_agreed IS NULL
      AND confirmation_token_id IS NULL
      AND contract_reference IS NULL
      AND notes IS NULL
    )
  );
