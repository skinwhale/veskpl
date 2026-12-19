-- The runner wraps the rewrite and the validated constraint in one transaction.
-- Lock both write paths before changing either side of the member mirror.
LOCK TABLE referral_code IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE subscriber IN SHARE ROW EXCLUSIVE MODE NOWAIT;
ALTER TABLE referral_code DISABLE TRIGGER referral_code_identity;

DO $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  alphabet_length constant integer := length(alphabet);
  unbiased_maximum constant integer := 256 - 256 % alphabet_length;
  registered referral_code%ROWTYPE;
  candidate text;
  random_bytes bytea;
  sample integer;
BEGIN
  LOOP
    FOR registered IN
      SELECT * FROM referral_code
      WHERE code COLLATE "C" !~ '^[A-HJ-NP-Z2-9]{6,16}$'
      ORDER BY code
      LIMIT 500
    LOOP
      LOOP
        candidate := '';
        WHILE length(candidate) < 12 LOOP
          -- The first six bytes of a random UUID contain no version or variant bits.
          random_bytes := uuid_send(gen_random_uuid());
          FOR i IN 0..5 LOOP
            sample := get_byte(random_bytes, i);
            IF sample < unbiased_maximum THEN
              candidate := candidate || substr(alphabet, 1 + sample % alphabet_length, 1);
              EXIT WHEN length(candidate) = 12;
            END IF;
          END LOOP;
        END LOOP;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM referral_code WHERE code = candidate);
      END LOOP;

      -- Rename the registry row first. The subscriber trigger then finds
      -- the new row with the same owner, and has no old row to retire.
      UPDATE referral_code SET code = candidate WHERE code = registered.code;
      IF registered.owner_kind = 'member' AND registered.owner_id IS NOT NULL THEN
        UPDATE subscriber SET referral_code = candidate WHERE id = registered.owner_id;
      END IF;
    END LOOP;
    EXIT WHEN NOT FOUND;
  END LOOP;
END;
$$;

-- Run the deferred mirror checks before altering the registry again.
SET CONSTRAINTS referral_code_member_subscriber IMMEDIATE;
ALTER TABLE referral_code ENABLE TRIGGER referral_code_identity;
ALTER TABLE referral_code ADD CONSTRAINT referral_code_format
  CHECK (code COLLATE "C" ~ '^[A-HJ-NP-Z2-9]{6,16}$');
