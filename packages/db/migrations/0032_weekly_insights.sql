CREATE TABLE "weekly_insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"patterns" jsonb NOT NULL,
	"missing" text[] DEFAULT '{}'::text[] NOT NULL,
	"rules_version" text NOT NULL,
	"texts" jsonb,
	"ai_calls" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weekly_insights_user_week_unique" UNIQUE("user_id","week_start"),
	CONSTRAINT "weekly_insights_patterns" CHECK (jsonb_array_length("weekly_insights"."patterns") <= 3),
	CONSTRAINT "weekly_insights_ai_calls" CHECK ("weekly_insights"."ai_calls" between 0 and 3),
	CONSTRAINT "weekly_insights_week_start_monday" CHECK (extract(isodow from "weekly_insights"."week_start") = 1)
);
--> statement-breakpoint
ALTER TABLE "weekly_insights" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "weekly_insights" ADD CONSTRAINT "weekly_insights_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "weekly_insights_select_own" ON "weekly_insights" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("weekly_insights"."user_id" = (select auth.uid()));