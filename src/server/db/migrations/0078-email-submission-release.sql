-- Gate 8 run 2 (G8-2-I1): a provider's definite refusal releases the marker.
-- The marker stays write-once otherwise. It may return to empty only in the
-- update that records the refusal, adds one attempt and keeps the send queued.
CREATE OR REPLACE FUNCTION protect_email_submission_marker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.submission_started_at IS NOT NULL AND
     (NEW.submission_started_at, NEW.submission_sha256) IS DISTINCT FROM
     (OLD.submission_started_at, OLD.submission_sha256) AND
     NOT (NEW.submission_started_at IS NULL AND
          NEW.submission_sha256 IS NULL AND
          OLD.state = 'queued' AND NEW.state = 'queued' AND
          NEW.attempts = OLD.attempts + 1 AND
          NEW.last_error IS NOT DISTINCT FROM 'provider_rejected') THEN
    RAISE EXCEPTION 'the email submission marker is immutable';
  END IF;
  RETURN NEW;
END
$$;
