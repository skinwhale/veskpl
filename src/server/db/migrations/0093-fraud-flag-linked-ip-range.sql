-- E8-02 (D-245 item 1): the linked-IP-range review flag. When a referred
-- member verifies and their stored IP-prefix hash equals their referrer's, one
-- `linked_ip_range` flag is raised on the referred member. Its detail holds
-- only the rule, its version and the referrer's subscriber UUID; never a hash,
-- an IP, a SteamID64 or a device key.
--
-- Additive: the new CHECK is a superset of the old one, so every existing row
-- still satisfies it and a previous image never writes the new kind.
ALTER TABLE fraud_flag DROP CONSTRAINT fraud_flag_kind_check,
  ADD CONSTRAINT fraud_flag_kind_check CHECK (kind IN (
    'disposable_domain','no_mx','self_referral','duplicate_identity',
    'ip_velocity','manual','challenge_timeout','verified_address_conflict',
    'linked_ip_range'
  ));

-- referral_edge is written once per referred member (E4-05, ADR-005), so one
-- flag per referred member is one flag per pair, whatever its review state.
CREATE UNIQUE INDEX uq_fraud_flag_linked_ip_range
  ON fraud_flag (subscriber_id)
  WHERE kind = 'linked_ip_range';
