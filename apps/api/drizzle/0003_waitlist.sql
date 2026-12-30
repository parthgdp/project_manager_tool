CREATE TABLE "waitlist" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"company_size" text,
	"current_tool" text,
	"role" text,
	"source" text,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_email_unique" UNIQUE("email")
);
--> statement-breakpoint
-- Platform-owned table: customers (app_user) get no access at all; only the owner role (db/system.ts) uses it.
REVOKE ALL ON waitlist FROM app_user;--> statement-breakpoint
ALTER TABLE waitlist ENABLE ROW LEVEL SECURITY;
