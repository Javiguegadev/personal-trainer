CREATE TABLE "user_achievements" (
	"user_id" uuid NOT NULL,
	"code" text NOT NULL,
	"earned_on" date NOT NULL,
	"points" smallint NOT NULL,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_achievements_user_id_code_pk" PRIMARY KEY("user_id","code"),
	CONSTRAINT "user_achievements_points" CHECK ("user_achievements"."points" > 0)
);
--> statement-breakpoint
ALTER TABLE "user_achievements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "weekly_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"offers" jsonb NOT NULL,
	"chosen_kind" text,
	"completed_on" date,
	"points" smallint DEFAULT 0 NOT NULL,
	"seen_at" timestamp with time zone,
	"rules_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weekly_challenges_user_week_unique" UNIQUE("user_id","week_start"),
	CONSTRAINT "weekly_challenges_offers" CHECK (jsonb_array_length("weekly_challenges"."offers") <= 3),
	CONSTRAINT "weekly_challenges_completed" CHECK (case when "weekly_challenges"."completed_on" is null then "weekly_challenges"."points" = 0 else "weekly_challenges"."chosen_kind" is not null and "weekly_challenges"."points" > 0 end),
	CONSTRAINT "weekly_challenges_week_start_monday" CHECK (extract(isodow from "weekly_challenges"."week_start") = 1)
);
--> statement-breakpoint
ALTER TABLE "weekly_challenges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "challenges_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_challenges" ADD CONSTRAINT "weekly_challenges_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "user_achievements_select_own" ON "user_achievements" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("user_achievements"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "weekly_challenges_select_own" ON "weekly_challenges" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("weekly_challenges"."user_id" = (select auth.uid()));