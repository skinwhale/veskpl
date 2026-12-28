-- E4-12 (OQ-19, D-241 Q2): a leaderboard snapshot row may carry the member's
-- stored Steam profile name beside its handle. The handle stays on every row,
-- because erasure (the leaderboard_erasure trigger) and the data-request
-- export find a person's rows by it. The 10-row cap, the key set otherwise,
-- the contiguous ranks and the handle format are unchanged; the name, when
-- present, is a string of 1 to 128 characters, as subscriber.steam_persona is.
CREATE OR REPLACE FUNCTION valid_leaderboard_entries(value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN jsonb_typeof(value) <> 'array' OR jsonb_array_length(value) > 10
    THEN false ELSE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(value) WITH ORDINALITY AS item(entry, position)
      WHERE jsonb_typeof(entry) <> 'object'
        OR COALESCE(
          (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(entry) AS key),
          ARRAY[]::text[]
        ) NOT IN (
            ARRAY['confirmed_referrals', 'display_handle', 'rank']::text[],
            ARRAY['confirmed_referrals', 'display_handle', 'public_name', 'rank']::text[]
          )
        OR jsonb_typeof(entry->'rank') <> 'number'
        OR (entry->>'rank') !~ '^[1-9][0-9]*$'
        OR (entry->>'rank')::integer <> position
        OR jsonb_typeof(entry->'confirmed_referrals') <> 'number'
        OR (entry->>'confirmed_referrals') !~ '^[0-9]+$'
        OR jsonb_typeof(entry->'display_handle') <> 'string'
        OR (entry->>'display_handle') !~ '^[A-Za-z0-9_-]{12}$'
        OR (entry ? 'public_name' AND (
          jsonb_typeof(entry->'public_name') <> 'string'
          OR char_length(entry->>'public_name') NOT BETWEEN 1 AND 128
        ))
    ) END;
$$;
