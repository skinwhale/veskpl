-- E7-06 (D-267 item 2): the weekly run reads and stores no leaderboard
-- snapshot. Drop the check that a started run names one, then the column.
-- Its readers change in the same ticket: the site's snapshot choice and the
-- data copy no longer read it. Queued mail whose payload still carries
-- snapshot_id stays valid under email_send_payload_references_only.
ALTER TABLE weekly_campaign_run DROP CONSTRAINT weekly_started_has_snapshot;
ALTER TABLE weekly_campaign_run DROP COLUMN snapshot_id;
