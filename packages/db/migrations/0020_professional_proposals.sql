CREATE TYPE "public"."pro_proposal_kind" AS ENUM('plan', 'routine', 'targets');--> statement-breakpoint
CREATE TYPE "public"."pro_proposal_status" AS ENUM('pending', 'accepted', 'rejected', 'withdrawn', 'expired');--> statement-breakpoint
CREATE TABLE "pro_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid,
	"client_id" uuid NOT NULL,
	"pro_id" uuid,
	"kind" "pro_proposal_kind" NOT NULL,
	"payload" jsonb NOT NULL,
	"note" text,
	"status" "pro_proposal_status" DEFAULT 'pending' NOT NULL,
	"first_date" date,
	"last_date" date,
	"expires_at" timestamp with time zone,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"reason" text,
	CONSTRAINT "pro_proposals_dates" CHECK (case when "pro_proposals"."kind" = 'plan' then "pro_proposals"."first_date" is not null and "pro_proposals"."last_date" >= "pro_proposals"."first_date" and "pro_proposals"."expires_at" is null else "pro_proposals"."first_date" is null and "pro_proposals"."last_date" is null and "pro_proposals"."expires_at" is not null end),
	CONSTRAINT "pro_proposals_decided" CHECK (("pro_proposals"."status" = 'pending') = ("pro_proposals"."decided_at" is null)),
	CONSTRAINT "pro_proposals_text_lengths" CHECK (coalesce(char_length("pro_proposals"."note"), 0) <= 500 and coalesce(char_length("pro_proposals"."reason"), 0) <= 500)
);
--> statement-breakpoint
ALTER TABLE "pro_proposals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "target_overrides" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"kcal" integer NOT NULL,
	"protein_g" integer NOT NULL,
	"carbs_g" integer NOT NULL,
	"fat_g" integer NOT NULL,
	"proposal_id" uuid,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"suspended_at" timestamp with time zone,
	CONSTRAINT "target_overrides_values" CHECK ("target_overrides"."kcal" > 0 and "target_overrides"."protein_g" >= 0 and "target_overrides"."carbs_g" >= 0 and "target_overrides"."fat_g" >= 0)
);
--> statement-breakpoint
ALTER TABLE "target_overrides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "planned_meal_items" ADD COLUMN "proposal_id" uuid;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD COLUMN "proposal_id" uuid;--> statement-breakpoint
ALTER TABLE "pro_proposals" ADD CONSTRAINT "pro_proposals_link_id_pro_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."pro_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_proposals" ADD CONSTRAINT "pro_proposals_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_proposals" ADD CONSTRAINT "pro_proposals_pro_id_professional_profiles_user_id_fk" FOREIGN KEY ("pro_id") REFERENCES "public"."professional_profiles"("user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "target_overrides" ADD CONSTRAINT "target_overrides_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "target_overrides" ADD CONSTRAINT "target_overrides_proposal_id_pro_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."pro_proposals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pro_proposals_link_status_idx" ON "pro_proposals" USING btree ("link_id","status");--> statement-breakpoint
CREATE INDEX "pro_proposals_client_sent_idx" ON "pro_proposals" USING btree ("client_id","sent_at");--> statement-breakpoint
CREATE INDEX "pro_proposals_pro_idx" ON "pro_proposals" USING btree ("pro_id");--> statement-breakpoint
ALTER TABLE "planned_meal_items" ADD CONSTRAINT "planned_meal_items_proposal_id_pro_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."pro_proposals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD CONSTRAINT "planned_workouts_proposal_id_pro_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."pro_proposals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_meal_items_proposal_idx" ON "planned_meal_items" USING btree ("proposal_id") WHERE "planned_meal_items"."proposal_id" is not null;--> statement-breakpoint
CREATE INDEX "planned_workouts_proposal_idx" ON "planned_workouts" USING btree ("proposal_id") WHERE "planned_workouts"."proposal_id" is not null;--> statement-breakpoint
CREATE POLICY "pro_proposals_select_own" ON "pro_proposals" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("pro_proposals"."client_id" = (select auth.uid()) or "pro_proposals"."pro_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "target_overrides_select_own" ON "target_overrides" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("target_overrides"."user_id" = (select auth.uid()));