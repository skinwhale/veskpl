-- E4-05: attribution is first touch and immutable. An edge's referrer and
-- referred member are written once at the friend's first Steam sign-in; the
-- only later change is erasure detaching an endpoint to NULL.
CREATE FUNCTION protect_referral_edge_endpoints() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.referrer_id IS NOT NULL AND NEW.referrer_id IS DISTINCT FROM OLD.referrer_id)
    OR (NEW.referred_id IS NOT NULL AND NEW.referred_id IS DISTINCT FROM OLD.referred_id) THEN
    RAISE EXCEPTION 'referral_edge endpoints are write-once';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER referral_edge_endpoints_write_once
  BEFORE UPDATE OF referrer_id, referred_id ON referral_edge
  FOR EACH ROW EXECUTE FUNCTION protect_referral_edge_endpoints();
