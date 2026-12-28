-- E4-06: drain the previous release's intake before upgrading.
LOCK TABLE partner_form_intake IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM partner_form_intake WHERE expires_at > CURRENT_TIMESTAMP) THEN
    RAISE EXCEPTION 'E4-06 requires draining unexpired partner form intake before migration';
  END IF;
END;
$$;

-- FOUNDER-INPUT P-030: refuse the upgrade while a standard partner exists.
LOCK TABLE partner IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM partner WHERE partner_type = 'standard') THEN
    RAISE EXCEPTION 'E4-06 cannot migrate a standard partner';
  END IF;
END;
$$;

ALTER TABLE partner
  -- FOUNDER-INPUT P-031: the constant default marks existing rows without a rewrite.
  ADD COLUMN legacy_application boolean NOT NULL DEFAULT true,
  ADD COLUMN social_handles jsonb,
  ADD COLUMN promotion_platforms text[],
  ADD COLUMN follower_range text,
  ADD COLUMN contact_method text,
  ADD COLUMN contact_value text,
  ADD COLUMN application_note text,
  ADD COLUMN no_gambling boolean,
  ADD COLUMN steam_id64 text UNIQUE,
  ALTER COLUMN partner_type DROP NOT NULL,
  DROP CONSTRAINT partner_type_value,
  DROP CONSTRAINT partner_required_fields,
  DROP CONSTRAINT partner_purged_fields;

ALTER TABLE partner ALTER COLUMN legacy_application SET DEFAULT false;
ALTER TABLE partner
  ADD CONSTRAINT partner_type_value CHECK (partner_type IN ('creator', 'community', 'vendor')),
  ADD CONSTRAINT partner_type_at_approval CHECK (
    (legacy_application OR status NOT IN ('unconfirmed', 'applied') OR partner_type IS NULL)
    AND (status NOT IN ('approved', 'contract_sent', 'active', 'paused', 'terminated')
      OR partner_type IS NOT NULL)
  ),
  ADD CONSTRAINT partner_steam_id_shape CHECK (
    steam_id64 IS NULL OR (steam_id64 ~ '^[0-9]{17}$' AND contract_signed_at IS NOT NULL)
  ),
  ADD CONSTRAINT partner_contact_shape CHECK (
    contact_method IS NULL OR (
      (contact_method = 'email' AND subscriber_id IS NOT NULL AND contact_value IS NULL)
      OR (contact_method IN ('discord', 'whatsapp', 'telegram')
        AND subscriber_id IS NULL AND confirmation_token_id IS NULL AND NOT created_subscriber
        AND contact_value IS NOT NULL AND char_length(contact_value) BETWEEN 1 AND 100
        AND status <> 'unconfirmed')
    )
  ),
  ADD CONSTRAINT partner_required_fields CHECK (
    personal_data_purged_at IS NOT NULL OR CASE WHEN legacy_application THEN
      subscriber_id IS NOT NULL
      AND full_name IS NOT NULL
      AND country_of_residence IS NOT NULL
      AND channels IS NOT NULL
      AND handles IS NOT NULL
      AND audience_size IS NOT NULL
      AND promotion_plan IS NOT NULL
      AND requested_code IS NOT NULL
      AND programme_terms_agreed
    ELSE
      social_handles IS NOT NULL AND jsonb_typeof(social_handles) = 'object'
      AND social_handles <> '{}'::jsonb
      AND promotion_platforms IS NOT NULL AND cardinality(promotion_platforms) BETWEEN 1 AND 9
      AND promotion_platforms <@ ARRAY[
        'x', 'youtube', 'twitch', 'kick', 'tiktok', 'instagram', 'discord', 'reddit', 'other'
      ]::text[]
      AND social_handles ?& promotion_platforms
      AND follower_range IS NOT NULL
      AND follower_range IN ('under_5000', '5000_19999', '20000_49999', '50000_plus')
      AND contact_method IS NOT NULL
      AND no_gambling IS TRUE
      AND (application_note IS NULL OR char_length(application_note) BETWEEN 1 AND 500)
      AND full_name IS NULL AND country_of_residence IS NULL AND channels IS NULL
      AND handles IS NULL AND audience_size IS NULL AND promotion_plan IS NULL
      AND requested_code IS NULL AND company_name IS NULL AND programme_terms_agreed IS NULL
    END
  ),
  ADD CONSTRAINT partner_purged_fields CHECK (
    personal_data_purged_at IS NULL OR (
      subscriber_id IS NULL AND full_name IS NULL AND country_of_residence IS NULL
      AND channels IS NULL AND handles IS NULL AND audience_size IS NULL
      AND promotion_plan IS NULL AND requested_code IS NULL AND company_name IS NULL
      AND programme_terms_agreed IS NULL AND confirmation_token_id IS NULL
      AND contract_reference IS NULL AND notes IS NULL
      AND social_handles IS NULL AND promotion_platforms IS NULL AND follower_range IS NULL
      AND contact_method IS NULL AND contact_value IS NULL AND application_note IS NULL
      AND no_gambling IS NULL
    )
  );

REVOKE INSERT (
  full_name, country_of_residence, channels, handles, audience_size, promotion_plan,
  requested_code, company_name, programme_terms_agreed
) ON partner FROM velskins_app;
GRANT INSERT (
  applied_at, social_handles, promotion_platforms, follower_range, contact_method,
  contact_value, application_note, no_gambling
) ON partner TO velskins_app;
GRANT UPDATE (
  social_handles, promotion_platforms, follower_range, contact_method,
  contact_value, application_note, no_gambling, steam_id64
) ON partner TO velskins_app;

CREATE TABLE partner_signup_link (
  id uuid PRIMARY KEY,
  partner_id uuid NOT NULL UNIQUE REFERENCES partner (id),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
  consumed_at timestamptz CHECK (consumed_at >= issued_at AND consumed_at < expires_at)
);
REVOKE ALL ON partner_signup_link FROM PUBLIC;
GRANT SELECT, INSERT ON partner_signup_link TO velskins_app;
GRANT UPDATE (id, token_hash, issued_at, expires_at, consumed_at)
  ON partner_signup_link TO velskins_app;

CREATE OR REPLACE FUNCTION guard_partner_lifecycle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
      OR NEW.created_subscriber IS DISTINCT FROM OLD.created_subscriber
      OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'partner id, submission and creation facts are immutable';
    END IF;
    IF NEW.subscriber_id IS DISTINCT FROM OLD.subscriber_id
      AND NEW.subscriber_id IS NOT NULL THEN
      RAISE EXCEPTION 'partner subscriber can only be cleared';
    END IF;
    IF OLD.personal_data_purged_at IS NOT NULL
      AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'a purged application keeps its status';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF (OLD.status, NEW.status) NOT IN (
        ('unconfirmed', 'applied'),
        ('applied', 'approved'),
        ('applied', 'rejected'),
        ('approved', 'contract_sent'),
        ('approved', 'rejected'),
        ('contract_sent', 'active'),
        ('contract_sent', 'rejected'),
        ('active', 'paused'),
        ('active', 'terminated'),
        ('paused', 'active'),
        ('paused', 'terminated')
      ) THEN
        RAISE EXCEPTION 'partner status cannot move from % to %',
          OLD.status, NEW.status;
      END IF;
      IF NEW.status_changed_at < OLD.status_changed_at THEN
        RAISE EXCEPTION 'partner status_changed_at cannot move backwards';
      END IF;
      -- Approval registers the partner code first (E11.7-06 approve).
      IF NEW.status = 'approved' AND NOT EXISTS (
        SELECT 1 FROM referral_code
        WHERE owner_kind = 'partner' AND owner_id = NEW.id
      ) THEN
        RAISE EXCEPTION 'an approved partner has a registered partner code';
      END IF;
    ELSIF NEW.status_changed_at IS DISTINCT FROM OLD.status_changed_at THEN
      RAISE EXCEPTION 'partner status_changed_at changes only with the status';
    END IF;

    -- The contract record is written once, by the transition that records it.
    IF NEW.contract_sent_at IS DISTINCT FROM OLD.contract_sent_at
      AND NOT (OLD.status = 'approved' AND NEW.status = 'contract_sent') THEN
      RAISE EXCEPTION 'partner contract_sent_at is set only by contract-sent';
    END IF;
    IF (NEW.contract_signed_at IS DISTINCT FROM OLD.contract_signed_at
        OR NEW.contract_version IS DISTINCT FROM OLD.contract_version)
      AND NOT (OLD.status = 'contract_sent' AND NEW.status = 'active') THEN
      RAISE EXCEPTION 'partner contract signing is recorded only by contract-signed';
    END IF;
    IF NEW.contract_reference IS DISTINCT FROM OLD.contract_reference
      AND NOT (OLD.status = 'contract_sent' AND NEW.status = 'active')
      AND NOT (NEW.contract_reference IS NULL AND NEW.personal_data_purged_at IS NOT NULL) THEN
      RAISE EXCEPTION 'partner contract_reference is set by contract-signed and cleared only by a purge';
    END IF;
  END IF;

  -- FOUNDER-INPUT P-031: only rows already present at migration are legacy.
  IF (TG_OP = 'INSERT' AND NEW.legacy_application)
    OR (TG_OP = 'UPDATE' AND NEW.legacy_application IS DISTINCT FROM OLD.legacy_application) THEN
    RAISE EXCEPTION 'the legacy application marker is fixed at migration';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'applied' AND NEW.status = 'approved'
    AND NEW.legacy_application THEN
    RAISE EXCEPTION 'legacy applications cannot be approved';
  END IF;
  IF NOT NEW.legacy_application AND NEW.status = 'rejected'
    AND (TG_OP = 'INSERT' OR OLD.status = 'applied')
    AND NEW.partner_type IS NOT NULL THEN
    RAISE EXCEPTION 'a partner kind is set only on approval';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.steam_id64 IS NOT NULL AND NEW.steam_id64 IS NOT NULL
    AND NEW.steam_id64 IS DISTINCT FROM OLD.steam_id64 THEN
    RAISE EXCEPTION 'a linked partner cannot change Steam account';
  END IF;

  IF NEW.status <> 'unconfirmed'
    AND (NEW.legacy_application OR NEW.contact_method = 'email')
    AND (TG_OP = 'INSERT' OR OLD.status = 'unconfirmed')
    AND NOT EXISTS (
      SELECT 1 FROM subscriber
      WHERE id = NEW.subscriber_id AND status = 'verified'
        AND (NEW.legacy_application OR (steam_id64 IS NULL AND verified_at IS NOT NULL))
    ) THEN
    RAISE EXCEPTION 'an email application must have a confirmed contact';
  END IF;
  RETURN NEW;
END; $$;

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
    SELECT 1 FROM partner p
    JOIN subscriber s ON s.steam_id64 = p.steam_id64
    WHERE p.id = NEW.partner_id AND s.id = NEW.referrer_id
      AND p.status = 'active' AND p.personal_data_purged_at IS NULL
      AND s.status = 'verified' AND s.verified_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'the referral partner must belong to the referrer';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION set_partner_code_active(partner_id uuid, make_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.referral_code code SET active = make_active
  WHERE code.owner_kind = 'partner' AND code.owner_id = partner_id
    AND code.active IS DISTINCT FROM make_active
    AND (NOT make_active OR EXISTS (
      SELECT 1 FROM public.partner p
      JOIN public.subscriber s ON s.steam_id64 = p.steam_id64
      WHERE p.id = partner_id AND p.status = 'active' AND p.personal_data_purged_at IS NULL
        AND s.status = 'verified' AND s.verified_at IS NOT NULL
    ));
END;
$$;

CREATE FUNCTION retire_changed_partner_code(partner_id uuid, old_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.referral_code SET active = false, owner_id = NULL
  WHERE owner_kind = 'partner' AND owner_id = partner_id AND code = old_code;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION retire_changed_partner_code(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION retire_changed_partner_code(uuid, text) TO velskins_app;
