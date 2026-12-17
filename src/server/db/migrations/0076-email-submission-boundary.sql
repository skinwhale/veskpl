-- Gate 8: record the rendered request before calling a delivery provider.
-- A rolled-back provider outcome still leaves its original submission marker.
ALTER TABLE email_send
  ADD COLUMN submission_started_at timestamptz,
  ADD COLUMN submission_sha256 text,
  ADD CONSTRAINT email_submission_marker CHECK (
    (submission_started_at IS NULL AND submission_sha256 IS NULL)
    OR (submission_started_at IS NOT NULL AND
        submission_sha256 IS NOT NULL AND submission_sha256 ~ '^[a-f0-9]{64}$')
  );
GRANT UPDATE (submission_started_at, submission_sha256) ON email_send TO velskins_app;

-- Serialise a suppression write and a dispatch's final check for that email.
-- The sender takes the same lock after its subscriber lock, before re-reading.
CREATE FUNCTION lock_email_suppression() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('email-suppression:' || OLD.email_normalised, 0));
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('email-suppression:' || NEW.email_normalised, 0));
    RETURN NEW;
  END IF;
  RETURN OLD;
END
$$;
CREATE TRIGGER email_suppression_boundary
BEFORE INSERT OR UPDATE OR DELETE ON suppression
FOR EACH ROW EXECUTE FUNCTION lock_email_suppression();

CREATE FUNCTION protect_email_submission_marker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.submission_started_at IS NOT NULL AND
     (NEW.submission_started_at, NEW.submission_sha256) IS DISTINCT FROM
     (OLD.submission_started_at, OLD.submission_sha256) THEN
    RAISE EXCEPTION 'the email submission marker is immutable';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER email_submission_marker_write_once
BEFORE UPDATE OF submission_started_at, submission_sha256 ON email_send
FOR EACH ROW EXECUTE FUNCTION protect_email_submission_marker();
