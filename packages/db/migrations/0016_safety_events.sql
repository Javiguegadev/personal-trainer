CREATE TABLE "safety_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"flag" text NOT NULL,
	"action" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_events_flag" CHECK ("safety_events"."flag" in ('ed_soft_stop')),
	CONSTRAINT "safety_events_action" CHECK ("safety_events"."action" in ('raised', 'lifted')),
	CONSTRAINT "safety_events_source" CHECK (("safety_events"."action" = 'raised' and "safety_events"."source" = 'assistant') or ("safety_events"."action" = 'lifted' and "safety_events"."source" in ('undo', 'user')))
);
--> statement-breakpoint
ALTER TABLE "safety_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "safety_events" ADD CONSTRAINT "safety_events_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "safety_events_user_created_idx" ON "safety_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE POLICY "safety_events_select_own" ON "safety_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("safety_events"."user_id" = (select auth.uid()));