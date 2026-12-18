-- E2-04: retire the legacy partner type, promotion channel and fields.
UPDATE partner
SET partner_type = 'standard'
WHERE partner_type = 'student_ambassador';

UPDATE partner
SET channels = CASE
  WHEN cardinality(array_remove(channels, 'campus_offline')) = 0
    THEN ARRAY['other']::text[]
  ELSE array_remove(channels, 'campus_offline')
END
WHERE 'campus_offline' = ANY(channels);

ALTER TABLE partner
  DROP CONSTRAINT partner_type_value,
  DROP CONSTRAINT partner_channels,
  DROP CONSTRAINT partner_purged_fields,
  DROP CONSTRAINT partner_ambassador_university,
  DROP CONSTRAINT partner_university,
  DROP CONSTRAINT partner_student_email,
  DROP COLUMN university,
  DROP COLUMN student_email;

ALTER TABLE partner ADD CONSTRAINT partner_type_value CHECK (
  partner_type IN ('standard', 'creator')
);
ALTER TABLE partner ADD CONSTRAINT partner_channels CHECK (
  channels IS NULL OR (
    cardinality(channels) BETWEEN 1 AND 9
    AND channels <@ ARRAY[
      'tiktok', 'youtube', 'instagram', 'x', 'discord', 'telegram_whatsapp',
      'newsletter_blog', 'other'
    ]::text[]
  )
);
ALTER TABLE partner ADD CONSTRAINT partner_purged_fields CHECK (
  personal_data_purged_at IS NULL OR (
    subscriber_id IS NULL
    AND full_name IS NULL
    AND country_of_residence IS NULL
    AND channels IS NULL
    AND handles IS NULL
    AND audience_size IS NULL
    AND promotion_plan IS NULL
    AND requested_code IS NULL
    AND company_name IS NULL
    AND age_confirmed IS NULL
    AND programme_terms_agreed IS NULL
    AND confirmation_token_id IS NULL
    AND contract_reference IS NULL
    AND notes IS NULL
  )
);
