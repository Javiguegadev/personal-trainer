CREATE TYPE "public"."hrv_method" AS ENUM('sdnn', 'rmssd');--> statement-breakpoint
CREATE TABLE "health_days" (
	"user_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"platform" "health_platform" NOT NULL,
	"sleep_started_at" timestamp with time zone,
	"sleep_ended_at" timestamp with time zone,
	"light_minutes" smallint,
	"deep_minutes" smallint,
	"rem_minutes" smallint,
	"awake_minutes" smallint,
	"awakenings" smallint,
	"resting_hr" smallint,
	"hrv_ms" real,
	"hrv_method" "hrv_method",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "health_days_user_id_local_date_pk" PRIMARY KEY("user_id","local_date"),
	CONSTRAINT "health_days_sleep_times" CHECK (case when "health_days"."sleep_started_at" is null then "health_days"."sleep_ended_at" is null else coalesce("health_days"."sleep_ended_at" > "health_days"."sleep_started_at", false) end),
	CONSTRAINT "health_days_phases" CHECK (num_nonnulls("health_days"."light_minutes", "health_days"."deep_minutes", "health_days"."rem_minutes", "health_days"."awake_minutes", "health_days"."awakenings") in (0, 5) and ("health_days"."light_minutes" is null or "health_days"."sleep_started_at" is not null)),
	CONSTRAINT "health_days_phases_range" CHECK ("health_days"."light_minutes" is null or ("health_days"."light_minutes" between 0 and 960 and "health_days"."deep_minutes" between 0 and 960 and "health_days"."rem_minutes" between 0 and 960 and "health_days"."awake_minutes" between 0 and 960 and "health_days"."awakenings" between 0 and 200)),
	CONSTRAINT "health_days_resting_hr_range" CHECK ("health_days"."resting_hr" is null or "health_days"."resting_hr" between 25 and 150),
	CONSTRAINT "health_days_hrv" CHECK (("health_days"."hrv_ms" is null) = ("health_days"."hrv_method" is null) and ("health_days"."hrv_ms" is null or "health_days"."hrv_ms" between 1 and 300))
);
--> statement-breakpoint
ALTER TABLE "health_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workout_metrics" (
	"workout_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"platform" "health_platform" NOT NULL,
	"external_id" text NOT NULL,
	"distance_m" integer,
	"avg_hr" smallint,
	"max_hr" smallint,
	"zone_seconds" integer[],
	"zone_max_hr" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workout_metrics_external_id_length" CHECK (length("workout_metrics"."external_id") between 1 and 128),
	CONSTRAINT "workout_metrics_distance_range" CHECK ("workout_metrics"."distance_m" is null or "workout_metrics"."distance_m" between 1 and 1000000),
	CONSTRAINT "workout_metrics_hr_range" CHECK (("workout_metrics"."avg_hr" is null or "workout_metrics"."avg_hr" between 30 and 240) and ("workout_metrics"."max_hr" is null or "workout_metrics"."max_hr" between 30 and 240) and ("workout_metrics"."zone_max_hr" is null or "workout_metrics"."zone_max_hr" between 30 and 240)),
	CONSTRAINT "workout_metrics_zones" CHECK (("workout_metrics"."zone_seconds" is null) = ("workout_metrics"."zone_max_hr" is null) and ("workout_metrics"."zone_seconds" is null or cardinality("workout_metrics"."zone_seconds") = 5))
);
--> statement-breakpoint
ALTER TABLE "workout_metrics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "health_days" ADD CONSTRAINT "health_days_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_metrics" ADD CONSTRAINT "workout_metrics_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_metrics" ADD CONSTRAINT "workout_metrics_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_metrics_user_idx" ON "workout_metrics" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workout_metrics_store_idx" ON "workout_metrics" USING btree ("user_id","platform","external_id");--> statement-breakpoint
CREATE POLICY "health_days_select_own" ON "health_days" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("health_days"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "workout_metrics_select_own" ON "workout_metrics" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("workout_metrics"."user_id" = (select auth.uid()));