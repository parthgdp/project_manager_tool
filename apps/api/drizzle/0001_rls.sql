-- Row-Level Security: database-enforced org isolation (REQ-TEN-01/02, REQ-AUD-01).
--
-- App requests run inside withOrg(), which in one transaction does:
--   SET LOCAL ROLE app_user;
--   set_config('app.org_id', <session org>, true); set_config('app.user_id', <user>, true);
-- app_user is not a table owner and not a superuser, so every policy below applies to it.
-- If app.org_id is unset, the policies match nothing.
-- Better Auth and the few audited lookups in src/db/system.ts run as the owner role.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;--> statement-breakpoint
GRANT app_user TO CURRENT_USER;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_user;--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
  organizations, org_members, org_domains, invites, join_requests,
  workspaces, workspace_members, projects, tasks
TO app_user;--> statement-breakpoint
GRANT SELECT ON audit_logs TO app_user;--> statement-breakpoint
GRANT SELECT (id, name, email, email_verified, image, organization_id, created_at, updated_at) ON "user" TO app_user;--> statement-breakpoint
GRANT UPDATE (organization_id, updated_at) ON "user" TO app_user;--> statement-breakpoint

CREATE FUNCTION current_org_id() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.org_id', true), '') $$;--> statement-breakpoint
CREATE FUNCTION current_app_user_id() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '') $$;--> statement-breakpoint

-- Enable RLS and add the standard tenant policy to each org-owned table.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['org_members','org_domains','invites','join_requests',
                           'workspaces','workspace_members','projects','tasks']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO app_user
         USING (organization_id = current_org_id())
         WITH CHECK (organization_id = current_org_id())', t);
  END LOOP;
END $$;--> statement-breakpoint

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON organizations TO app_user
  USING (id = current_org_id()) WITH CHECK (id = current_org_id());--> statement-breakpoint

-- Users: you see people in your org, yourself, and people who asked to join your org.
-- The only column app_user can update is your own organization_id, and only to the current org.
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY user_select ON "user" FOR SELECT TO app_user
  USING (
    organization_id = current_org_id()
    OR id = current_app_user_id()
    OR id IN (SELECT user_id FROM join_requests WHERE organization_id = current_org_id())
  );--> statement-breakpoint
CREATE POLICY user_bind_org ON "user" FOR UPDATE TO app_user
  USING (id = current_app_user_id()) WITH CHECK (organization_id = current_org_id());--> statement-breakpoint

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_read ON audit_logs FOR SELECT TO app_user
  USING (organization_id = current_org_id());--> statement-breakpoint

-- organization_id is immutable once set (REQ-TEN-01).
CREATE FUNCTION prevent_org_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.organization_id IS NOT NULL AND NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'organization_id is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user','org_members','org_domains','invites','join_requests',
                           'workspaces','workspace_members','projects','tasks']
  LOOP
    EXECUTE format(
      'CREATE TRIGGER org_immutable BEFORE UPDATE OF organization_id ON %I
         FOR EACH ROW EXECUTE FUNCTION prevent_org_change()', t);
  END LOOP;
END $$;--> statement-breakpoint

-- Audit log is append-only, for every role (REQ-AUD-01).
CREATE FUNCTION audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;--> statement-breakpoint
CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_append_only();--> statement-breakpoint
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_append_only();
