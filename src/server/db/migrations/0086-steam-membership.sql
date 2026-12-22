ALTER TABLE subscriber
  ADD COLUMN steam_id64 text UNIQUE CHECK (steam_id64 ~ '^[0-9]{17}$'),
  ADD COLUMN email_submitted_at timestamptz,
  DROP CONSTRAINT subscriber_status_check,
  DROP CONSTRAINT subscriber_erased_identity,
  ADD CONSTRAINT subscriber_status_check CHECK (status IN (
    'signed_in','pending','verified','expired','unsubscribed','bounced',
    'disqualified','erasure_pending','erased'
  )),
  ADD CONSTRAINT subscriber_email_shape CHECK (
    (email IS NULL AND email_normalised IS NULL AND email_domain IS NULL
      AND (status = 'erased' OR (steam_id64 IS NOT NULL AND status IN ('signed_in','erasure_pending'))))
    OR
    (email IS NOT NULL AND email_normalised IS NOT NULL AND email_domain IS NOT NULL
      AND status NOT IN ('signed_in','erased'))
  ),
  ADD CONSTRAINT subscriber_erased_steam_identity CHECK (
    status <> 'erased' OR (steam_id64 IS NULL AND email_submitted_at IS NULL)
  );

ALTER TABLE brevo_contact_sync ADD COLUMN subscriber_id uuid REFERENCES subscriber(id);
UPDATE brevo_contact_sync b SET subscriber_id = s.id
FROM subscriber s WHERE s.email_normalised = b.email_normalised;
ALTER TABLE brevo_contact_sync
  ALTER COLUMN subscriber_id SET NOT NULL,
  DROP CONSTRAINT brevo_contact_sync_email_normalised_fkey,
  DROP CONSTRAINT brevo_contact_sync_pkey,
  ADD PRIMARY KEY (subscriber_id);
ALTER TABLE subscriber DROP CONSTRAINT uq_subscriber_email_normalised;
CREATE UNIQUE INDEX uq_subscriber_steam_verified_address
  ON subscriber (email_normalised) WHERE steam_id64 IS NOT NULL AND verified_at IS NOT NULL;
CREATE UNIQUE INDEX uq_subscriber_email_only_address
  ON subscriber (email_normalised) WHERE steam_id64 IS NULL;

-- FOUNDER-INPUT P-016: admission is recorded when the first address is accepted.
ALTER TABLE subscriber
  DROP CONSTRAINT subscriber_admission_age_policy_shape,
  ADD CONSTRAINT subscriber_admission_age_policy_shape CHECK (
    (status = 'erased' AND admission_age_policy IS NULL)
    OR (status <> 'erased' AND admission_age_policy IS NOT NULL
      AND admission_age_policy IN ('18_plus','13_plus'))
    OR (status IN ('signed_in','erasure_pending') AND steam_id64 IS NOT NULL
      AND email IS NULL AND admission_age_policy IS NULL)
  );
CREATE OR REPLACE FUNCTION preserve_subscriber_age_admission() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'erased' THEN
    NEW.admission_age_policy := NULL;
    NEW.giveaway_opt_in_at := NULL;
    NEW.giveaway_opt_in_source := NULL;
    RETURN NEW;
  END IF;
  IF OLD.admission_age_policy IS NOT NULL
      AND NEW.admission_age_policy IS DISTINCT FROM OLD.admission_age_policy THEN
    RAISE EXCEPTION 'subscriber.admission_age_policy is write-once';
  END IF;
  IF OLD.giveaway_opt_in_at IS NOT NULL AND (
    NEW.giveaway_opt_in_at IS DISTINCT FROM OLD.giveaway_opt_in_at OR
    NEW.giveaway_opt_in_source IS DISTINCT FROM OLD.giveaway_opt_in_source
  ) THEN
    RAISE EXCEPTION 'subscriber.giveaway_opt_in_at is write-once';
  END IF;
  RETURN NEW;
END;
$$;

-- Address writes on Steam members are permitted only on joining, expiry and erasure.
CREATE FUNCTION protect_steam_member_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'erased' THEN
    NEW.steam_id64 := NULL;
    NEW.email_submitted_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.steam_id64 IS DISTINCT FROM NEW.steam_id64 THEN
    RAISE EXCEPTION 'subscriber.steam_id64 is write-once';
  END IF;
  IF (NEW.email, NEW.email_normalised, NEW.email_domain, NEW.email_submitted_at)
      IS DISTINCT FROM (OLD.email, OLD.email_normalised, OLD.email_domain, OLD.email_submitted_at)
    AND NOT (OLD.steam_id64 IS NOT NULL AND (
      (OLD.status = 'signed_in' AND NEW.status = 'pending' AND NEW.email_submitted_at IS NOT NULL)
      OR (OLD.status = 'pending' AND NEW.status = 'signed_in' AND NEW.email_submitted_at IS NULL)
    )) THEN
    RAISE EXCEPTION 'subscriber address changed outside the email step';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscriber_steam_identity BEFORE UPDATE ON subscriber
  FOR EACH ROW EXECUTE FUNCTION protect_steam_member_identity();
GRANT INSERT (steam_id64, created_at, updated_at) ON subscriber TO velskins_app;
GRANT UPDATE (email, email_normalised, email_domain, email_submitted_at, admission_age_policy)
  ON subscriber TO velskins_app;

ALTER TABLE fraud_flag DROP CONSTRAINT fraud_flag_kind_check,
  ADD CONSTRAINT fraud_flag_kind_check CHECK (kind IN (
    'disposable_domain','no_mx','self_referral','duplicate_identity',
    'ip_velocity','manual','challenge_timeout','verified_address_conflict'
  ));
CREATE UNIQUE INDEX uq_fraud_flag_verified_address_conflict
  ON fraud_flag (subscriber_id, (detail->>'address_hash'))
  WHERE kind = 'verified_address_conflict' AND detail ? 'address_hash';

ALTER TABLE verification_token
  ADD COLUMN dsr_co_subject_id uuid REFERENCES subscriber(id),
  ADD CONSTRAINT verification_token_dsr_co_subject CHECK (
    dsr_co_subject_id IS NULL
    OR (purpose IN ('dsr_export','dsr_delete') AND dsr_co_subject_id <> subscriber_id)
  );
GRANT INSERT (dsr_co_subject_id) ON verification_token TO velskins_app;

ALTER TABLE dsr_erasure ADD COLUMN verified_member_at_request boolean NOT NULL DEFAULT false;
CREATE FUNCTION protect_erasure_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.verified_member_at_request IS DISTINCT FROM OLD.verified_member_at_request THEN
    RAISE EXCEPTION 'dsr_erasure.verified_member_at_request is write-once';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER dsr_erasure_verified_member_write_once
  BEFORE UPDATE ON dsr_erasure FOR EACH ROW EXECUTE FUNCTION protect_erasure_verification();

CREATE OR REPLACE FUNCTION record_detached_referral_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.referred_id IS NOT NULL OR NEW.referrer_id IS NULL THEN
    NEW.referred_verified_on_detachment := false;
  ELSIF OLD.referred_id IS NOT NULL THEN
    NEW.referred_verified_on_detachment := EXISTS (
      SELECT 1 FROM dsr_erasure WHERE subscriber_id = OLD.referred_id AND verified_member_at_request
    );
  END IF;
  RETURN NEW;
END;
$$;
UPDATE referral_edge SET referred_verified_on_detachment = false WHERE referred_verified_on_detachment;
WITH counts AS (
  SELECT e.referrer_id, count(*)::integer AS total
  FROM referral_edge e LEFT JOIN subscriber friend ON friend.id = e.referred_id
  WHERE e.state = 'confirmed' AND e.voided_at IS NULL
    AND ((friend.status = 'verified' AND friend.steam_id64 IS NOT NULL AND friend.verified_at IS NOT NULL)
      OR (e.referred_id IS NULL AND e.referred_verified_on_detachment))
  GROUP BY e.referrer_id
)
UPDATE subscriber s SET confirmed_referrals = COALESCE(counts.total, 0)
FROM subscriber candidate LEFT JOIN counts ON counts.referrer_id = candidate.id
WHERE s.id = candidate.id AND s.confirmed_referrals IS DISTINCT FROM COALESCE(counts.total, 0);
