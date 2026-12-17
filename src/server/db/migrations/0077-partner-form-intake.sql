-- D-089: intake commits before any membership processing. Successful, expired
-- and erased work is deleted, including the personal payload.
CREATE TABLE partner_form_intake (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('application', 'recovery')),
  email_normalised text NOT NULL CHECK (
    length(email_normalised) BETWEEN 3 AND 508 AND
    email_normalised = btrim(email_normalised)
  ),
  application jsonb,
  ip_prefix_hash bytea,
  challenge_timed_out boolean NOT NULL,
  screen_no_mx boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL,
  expires_at timestamptz GENERATED ALWAYS AS ((received_at AT TIME ZONE 'UTC' + interval '24 hours') AT TIME ZONE 'UTC') STORED,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
  CONSTRAINT partner_form_intake_payload CHECK (
    (kind = 'recovery' AND application IS NULL AND ip_prefix_hash IS NULL AND NOT screen_no_mx)
    OR (kind = 'application' AND application IS NOT NULL AND
        jsonb_typeof(application) = 'object' AND octet_length(application::text) <= 16384
        AND ip_prefix_hash IS NOT NULL AND octet_length(ip_prefix_hash) = 32)
  ),
  CONSTRAINT partner_form_intake_retry_window CHECK (
    next_attempt_at >= received_at AND next_attempt_at < expires_at
  )
);
CREATE INDEX partner_form_intake_due ON partner_form_intake (next_attempt_at, id);
CREATE INDEX partner_form_intake_expiry ON partner_form_intake (expires_at, id);
CREATE INDEX partner_form_intake_email ON partner_form_intake (email_normalised, id);
REVOKE ALL ON partner_form_intake FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON partner_form_intake TO velskins_app;
GRANT UPDATE (attempts, next_attempt_at) ON partner_form_intake TO velskins_app;
