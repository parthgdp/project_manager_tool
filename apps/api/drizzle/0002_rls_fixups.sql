-- Re-applies two changes made to 0001_rls.sql after some local databases had already run it.
-- Safe on databases that ran either version of 0001.

-- Drizzle sets updated_at on every update, so app_user needs it alongside organization_id.
GRANT UPDATE (organization_id, updated_at) ON "user" TO app_user;--> statement-breakpoint

-- Admins need to see people who asked to join their org (they aren't org members yet).
DROP POLICY IF EXISTS user_select ON "user";--> statement-breakpoint
CREATE POLICY user_select ON "user" FOR SELECT TO app_user
  USING (
    organization_id = current_org_id()
    OR id = current_app_user_id()
    OR id IN (SELECT user_id FROM join_requests WHERE organization_id = current_org_id())
  );
