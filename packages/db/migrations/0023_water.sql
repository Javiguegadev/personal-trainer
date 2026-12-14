CREATE TABLE "water_days" (
	"user_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"hot_day" boolean NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "water_days_user_id_local_date_pk" PRIMARY KEY("user_id","local_date")
);
--> statement-breakpoint
ALTER TABLE "water_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "water_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"ml" smallint NOT NULL,
	"drank_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "water_entries_ml_range" CHECK ("water_entries"."ml" between 10 and 2000)
);
--> statement-breakpoint
ALTER TABLE "water_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "water_target_ml" smallint;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "contains_alcohol" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "water_days" ADD CONSTRAINT "water_days_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "water_entries" ADD CONSTRAINT "water_entries_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "water_entries_user_date_idx" ON "water_entries" USING btree ("user_id","local_date");--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_water_target_ml_range" CHECK ("profiles"."water_target_ml" is null or "profiles"."water_target_ml" between 500 and 5000);--> statement-breakpoint
CREATE POLICY "water_days_select_own" ON "water_days" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("water_days"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "water_entries_select_own" ON "water_entries" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("water_entries"."user_id" = (select auth.uid()));