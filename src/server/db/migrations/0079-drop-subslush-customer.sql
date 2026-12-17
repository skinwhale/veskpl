-- E2-08: remove the legacy customer marker and keep the erasure guard.
ALTER TABLE subscriber DROP COLUMN subslush_customer;
ALTER TABLE subscriber ADD CONSTRAINT subscriber_erased_fields CHECK (
  status <> 'erased' OR (
    category_preference IS NULL AND source IS NULL AND utm IS NULL
    AND giveaway_rules_version IS NULL AND referral_code IS NULL AND referred_by_id IS NULL AND access_window IS NULL
    AND signup_ip_prefix_hash IS NULL
    AND marketing_consent_at IS NULL AND marketing_consent_version IS NULL
    AND marketing_consent_source IS NULL AND NOT marketing_opt_in_pending
    AND marketing_opt_in_pending_version IS NULL AND verified_at IS NULL
    AND unsubscribed_at IS NULL AND expired_at IS NULL AND disqualified_at IS NULL
    AND disqualification_previous_status IS NULL AND disqualified_by_flag_id IS NULL
    AND confirmed_referrals=0 AND referral_tier=0 AND created_at IS NULL AND updated_at IS NULL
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
    access_window=NULL,signup_ip_prefix_hash=NULL,
    marketing_consent_at=NULL,marketing_consent_version=NULL,marketing_consent_source=NULL,
    marketing_opt_in_pending=false,marketing_opt_in_pending_version=NULL,
    verified_at=NULL,unsubscribed_at=NULL,expired_at=NULL,disqualified_at=NULL,
    disqualification_previous_status=NULL,disqualified_by_flag_id=NULL,
    confirmed_referrals=0,referral_tier=0,created_at=NULL,updated_at=NULL WHERE id=subject_id;
END; $$;
