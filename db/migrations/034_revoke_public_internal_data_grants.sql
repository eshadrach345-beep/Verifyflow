-- VerifyFlow application tables are accessed through the trusted server-side
-- PostgreSQL connection. The Supabase Data API roles must not hold direct
-- table or sequence privileges; RLS remains enabled as a second control.
DO $$
DECLARE
  item RECORD;
BEGIN
  FOR item IN
    SELECT format('%I.%I', n.nspname, c.relname) AS object_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname LIKE 'vf\_%' ESCAPE '\'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  LOOP
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE ' || item.object_name ||
      ' FROM PUBLIC, anon, authenticated';
  END LOOP;

  FOR item IN
    SELECT format('%I.%I', n.nspname, c.relname) AS object_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname LIKE 'vf\_%' ESCAPE '\'
      AND c.relkind = 'S'
  LOOP
    EXECUTE 'REVOKE ALL PRIVILEGES ON SEQUENCE ' || item.object_name ||
      ' FROM PUBLIC, anon, authenticated';
  END LOOP;
END $$;

-- Future VerifyFlow migrations run as the postgres owner role. Do not let
-- newly-created application tables or sequences automatically grant access
-- to Supabase's public API roles.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
