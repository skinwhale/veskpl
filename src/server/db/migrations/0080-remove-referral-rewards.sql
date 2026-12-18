-- E2-03: retain attribution and its endpoint constraint.
ALTER TABLE referral_edge ADD CONSTRAINT referral_edge_partner_endpoints
  CHECK (partner_id IS NULL OR (referrer_id IS NOT NULL AND referred_id IS NOT NULL));

CREATE OR REPLACE FUNCTION protect_partner_attribution() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.signup_confirmed_count IS DISTINCT FROM OLD.signup_confirmed_count THEN
      RAISE EXCEPTION 'referral signup count is immutable';
    END IF;
    IF (NEW.partner_id, NEW.attribution_method)
      IS DISTINCT FROM (OLD.partner_id, OLD.attribution_method)
      AND NOT (
        OLD.partner_id IS NULL AND NEW.partner_id IS NOT NULL
        AND NEW.attribution_method = 'retroactive'
        AND OLD.state = 'confirmed' AND OLD.voided_at IS NULL
      ) AND NOT (
        OLD.partner_id IS NOT NULL AND NEW.partner_id IS NULL
        AND NEW.attribution_method = OLD.attribution_method
        AND (NEW.referrer_id IS NULL OR NEW.referred_id IS NULL)
      ) THEN
      RAISE EXCEPTION 'referral attribution is fixed after assignment';
    END IF;
  END IF;

  IF NEW.partner_id IS NOT NULL AND (
    TG_OP = 'INSERT' OR NEW.partner_id IS DISTINCT FROM OLD.partner_id
      OR NEW.referrer_id IS DISTINCT FROM OLD.referrer_id
  ) AND NOT EXISTS (
    SELECT 1 FROM partner WHERE id = NEW.partner_id AND subscriber_id = NEW.referrer_id
  ) THEN
    RAISE EXCEPTION 'the referral partner must belong to the referrer';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE INSERT (welcome_discount_pct), UPDATE (welcome_discount_pct)
  ON referral_edge FROM velskins_app;
ALTER TABLE referral_edge DROP CONSTRAINT referral_edge_partner_discount_pair,
  DROP COLUMN welcome_discount_pct, DROP COLUMN reward_state;

DROP TRIGGER verification_order_window_write_once ON subscriber;
DROP FUNCTION preserve_verification_order_window();
REVOKE UPDATE (verification_order_window) ON subscriber FROM velskins_app;
ALTER TABLE subscriber DROP CONSTRAINT subscriber_erased_fields,
  DROP COLUMN verification_order_window, DROP COLUMN access_window, DROP COLUMN referral_tier;

ALTER TABLE subscriber ADD CONSTRAINT subscriber_erased_fields CHECK (
  status <> 'erased' OR (
    category_preference IS NULL AND source IS NULL AND utm IS NULL
    AND giveaway_rules_version IS NULL AND referral_code IS NULL AND referred_by_id IS NULL
    AND signup_ip_prefix_hash IS NULL
    AND marketing_consent_at IS NULL AND marketing_consent_version IS NULL
    AND marketing_consent_source IS NULL AND NOT marketing_opt_in_pending
    AND marketing_opt_in_pending_version IS NULL AND verified_at IS NULL
    AND unsubscribed_at IS NULL AND expired_at IS NULL AND disqualified_at IS NULL
    AND disqualification_previous_status IS NULL AND disqualified_by_flag_id IS NULL
    AND confirmed_referrals=0 AND created_at IS NULL AND updated_at IS NULL
  )
);
-- CREATE OR REPLACE preserves the existing function grants.
-- Keep ordinary application writers unable to replace an email address.
-- This narrowly scoped function can only null the identity of a pending subject.
CREATE OR REPLACE FUNCTION erase_subscriber_identity(subject_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.subscriber s JOIN public.dsr_erasure d
    ON d.subscriber_id=s.id WHERE s.id=subject_id AND s.status='erasure_pending'
    AND d.completed_at IS NULL) THEN
    RAISE EXCEPTION 'identity erasure requires a pending request';
  END IF;
  UPDATE public.subscriber SET status='erased', email=NULL,email_normalised=NULL,email_domain=NULL,
    category_preference=NULL,source=NULL,utm=NULL,giveaway_rules_version=NULL,
    referral_code=NULL,referred_by_id=NULL,
    signup_ip_prefix_hash=NULL,
    marketing_consent_at=NULL,marketing_consent_version=NULL,marketing_consent_source=NULL,
    marketing_opt_in_pending=false,marketing_opt_in_pending_version=NULL,
    verified_at=NULL,unsubscribed_at=NULL,expired_at=NULL,disqualified_at=NULL,
    disqualification_previous_status=NULL,disqualified_by_flag_id=NULL,
    confirmed_referrals=0,created_at=NULL,updated_at=NULL WHERE id=subject_id;
END; $$;

DROP TABLE milestone_award, referral_coupon, retained_partner_entitlement;

UPDATE email_send
SET state = 'failed',
    last_error = CASE WHEN submission_started_at IS NULL THEN 'legacy_unrecoverable'
      ELSE 'provider_outcome_uncertain' END,
    updated_at = CURRENT_TIMESTAMP
WHERE template = 'milestone_reached' AND state = 'queued';
