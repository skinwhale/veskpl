DO $$
DECLARE
  application_role_password text := current_setting('velskins.application_role_password', true);
BEGIN
  IF application_role_password IS NULL OR application_role_password = '' THEN
    RAISE EXCEPTION 'velskins.application_role_password must be set before applying this migration';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velskins_app') THEN
    CREATE ROLE velskins_app;
  END IF;

  EXECUTE format(
    'ALTER ROLE velskins_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L',
    application_role_password
  );
END;
$$;

GRANT USAGE ON SCHEMA public TO velskins_app;
REVOKE ALL PRIVILEGES ON TABLE audit_log FROM velskins_app;
GRANT SELECT, INSERT ON TABLE audit_log TO velskins_app;
