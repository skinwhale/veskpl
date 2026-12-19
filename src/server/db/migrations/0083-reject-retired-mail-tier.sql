-- Retain existing payloads while refusing new writes of the retired key.
CREATE FUNCTION reject_retired_mail_tier() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.payload ? 'tier'
     AND (TG_OP = 'INSERT' OR NEW.payload IS DISTINCT FROM OLD.payload) THEN
    RAISE EXCEPTION 'email_send payload cannot write the retired tier key';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION reject_retired_mail_tier() FROM PUBLIC;

CREATE TRIGGER email_send_reject_retired_tier
BEFORE INSERT OR UPDATE ON email_send
FOR EACH ROW EXECUTE FUNCTION reject_retired_mail_tier();
