-- E4-14 (D-273): a member enters Giveaway 1 by stating their country of
-- residence. One answer per member, written once: the country (any ISO
-- 3166-1 alpha-2 code, open or not), the time and the rules version and hash
-- in force. Whether the country is open is judged against the current
-- `campaign.giveaway1.openCountries` every time it is read, so no "open at
-- the time" value is stored. The country is personal data: it is never
-- logged, sent to analytics, shown publicly or exported to the marketplace.
CREATE TABLE giveaway_entry_country (
  subscriber_id uuid PRIMARY KEY REFERENCES subscriber(id),
  country text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  rules_version text NOT NULL CHECK (btrim(rules_version) <> ''),
  rules_sha256 bytea NOT NULL CHECK (octet_length(rules_sha256) = 32),
  answered_at timestamptz NOT NULL
);

REVOKE ALL ON giveaway_entry_country FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON giveaway_entry_country TO velskins_app;

-- An erasure subject cannot answer (as for giveaway entries).
CREATE TRIGGER giveaway_entry_country_erasure_guard
  BEFORE INSERT ON giveaway_entry_country
  FOR EACH ROW EXECUTE FUNCTION reject_erasure_entry();

-- Written once: no role changes a stored answer.
CREATE FUNCTION reject_giveaway_entry_country_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'a giveaway entry country answer is written once';
END;
$$;

CREATE TRIGGER giveaway_entry_country_write_once
  BEFORE UPDATE ON giveaway_entry_country
  FOR EACH ROW EXECUTE FUNCTION reject_giveaway_entry_country_update();

-- Erasure deletes the member's answer.
CREATE FUNCTION erase_giveaway_entry_country() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM giveaway_entry_country WHERE subscriber_id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER subscriber_giveaway_entry_country_erasure
  AFTER UPDATE OF status ON subscriber
  FOR EACH ROW WHEN (NEW.status = 'erased' AND OLD.status IS DISTINCT FROM 'erased')
  EXECUTE FUNCTION erase_giveaway_entry_country();
