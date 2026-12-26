-- GATE-3 (D-199 item 1, QA finding G3-1-I1): a launch announcement that
-- dispatch failed as send_window_expired (stand-in P-023) stays dropped, and
-- is now seen. Admin health counts the lapsed rows; maintenance claims each
-- lapsed row once and raises one P2 for the rows it claimed, so later runs
-- stay quiet. Only a lapsed launch row can carry the claim.
ALTER TABLE email_send ADD COLUMN lapse_alerted_at timestamptz;
ALTER TABLE email_send ADD CONSTRAINT email_send_lapse_alert_launch_only CHECK (
  lapse_alerted_at IS NULL OR (
    template = 'launch_announcement'
    AND state = 'failed'
    AND last_error = 'send_window_expired'
  )
);
CREATE INDEX idx_email_send_launch_lapsed
  ON email_send (id)
  WHERE template = 'launch_announcement' AND state = 'failed'
    AND last_error = 'send_window_expired';

GRANT SELECT (lapse_alerted_at) ON email_send TO velskins_app;
GRANT UPDATE (lapse_alerted_at) ON email_send TO velskins_app;
