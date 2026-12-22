CREATE TABLE member_session (
  id uuid PRIMARY KEY,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  steam_id64 text NOT NULL CHECK (steam_id64 ~ '^[0-9]{17}$'),
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL CHECK (last_seen_at >= created_at),
  expires_at timestamptz NOT NULL CHECK (expires_at > last_seen_at),
  rotated_from uuid REFERENCES member_session (id) ON DELETE SET NULL
);
CREATE INDEX member_session_steam_id64 ON member_session (steam_id64);
CREATE INDEX member_session_expiry ON member_session (expires_at, id);
REVOKE ALL ON member_session FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON member_session TO velskins_app;
GRANT UPDATE (last_seen_at, expires_at) ON member_session TO velskins_app;

CREATE TABLE openid_nonce (
  nonce text PRIMARY KEY,
  seen_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at >= seen_at)
);
CREATE INDEX openid_nonce_expiry ON openid_nonce (expires_at, nonce);
REVOKE ALL ON openid_nonce FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON openid_nonce TO velskins_app;

CREATE TABLE steam_openid_outage (
  singleton boolean PRIMARY KEY CHECK (singleton),
  observed_at timestamptz NOT NULL,
  started_at timestamptz CHECK (started_at <= observed_at),
  p2_alerted_at timestamptz CHECK (p2_alerted_at >= started_at),
  p1_alerted_at timestamptz CHECK (p1_alerted_at >= started_at),
  CHECK (started_at IS NOT NULL OR (p2_alerted_at IS NULL AND p1_alerted_at IS NULL))
);
INSERT INTO steam_openid_outage (singleton, observed_at) VALUES (true, '-infinity');
REVOKE ALL ON steam_openid_outage FROM PUBLIC;
GRANT SELECT ON steam_openid_outage TO velskins_app;
GRANT UPDATE (observed_at, started_at, p2_alerted_at, p1_alerted_at)
  ON steam_openid_outage TO velskins_app;

ALTER TABLE purge_job_run DROP CONSTRAINT purge_job_run_job_key_check;
ALTER TABLE purge_job_run ADD CONSTRAINT purge_job_run_job_key_check CHECK (
  job_key IN (
    'ip_prefix_retention',
    'rate_limit_retention',
    'verification_token_retention',
    'leaderboard_snapshot_purge',
    'partner_application_purge',
    'member_session_purge',
    'openid_nonce_purge'
  )
);
