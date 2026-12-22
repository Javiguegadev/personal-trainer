CREATE TABLE "training_adaptations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"program_id" uuid,
	"status" "review_status" NOT NULL,
	"changes" jsonb NOT NULL,
	"reasons" text[] DEFAULT '{}'::text[] NOT NULL,
	"inputs" jsonb NOT NULL,
	"rules_version" text NOT NULL,
	"ai_job_id" uuid,
	"texts" jsonb,
	"applied_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"before" jsonb,
	"deload_from" date,
	"deload_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "training_adaptations_user_week_unique" UNIQUE("user_id","week_start"),
	CONSTRAINT "training_adaptations_status" CHECK (("training_adaptations"."status" = 'no_change') = (jsonb_array_length("training_adaptations"."changes") = 0)),
	CONSTRAINT "training_adaptations_decided" CHECK (("training_adaptations"."status" in ('accepted', 'rejected')) = ("training_adaptations"."decided_at" is not null)),
	CONSTRAINT "training_adaptations_applied" CHECK (("training_adaptations"."status" = 'accepted') = (cardinality("training_adaptations"."applied_ids") > 0)),
	CONSTRAINT "training_adaptations_deload" CHECK (("training_adaptations"."deload_from" is null and "training_adaptations"."deload_to" is null) or ("training_adaptations"."deload_from" is not null and "training_adaptations"."deload_to" is not null and "training_adaptations"."deload_from" <= "training_adaptations"."deload_to" and "training_adaptations"."status" = 'accepted')),
	CONSTRAINT "training_adaptations_week_start_monday" CHECK (extract(isodow from "training_adaptations"."week_start") = 1)
);
--> statement-breakpoint
ALTER TABLE "training_adaptations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "program_exercises" ADD COLUMN "next_weight_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "program_exercises" ADD COLUMN "next_reps" smallint;--> statement-breakpoint
ALTER TABLE "program_exercises" ADD COLUMN "next_duration_s" integer;--> statement-breakpoint
ALTER TABLE "program_exercises" ADD COLUMN "next_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "training_adaptations" ADD CONSTRAINT "training_adaptations_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_adaptations" ADD CONSTRAINT "training_adaptations_program_id_workout_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."workout_programs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_adaptations" ADD CONSTRAINT "training_adaptations_ai_job_id_ai_jobs_id_fk" FOREIGN KEY ("ai_job_id") REFERENCES "public"."ai_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_adaptations_program_idx" ON "training_adaptations" USING btree ("program_id") WHERE "training_adaptations"."program_id" is not null;--> statement-breakpoint
CREATE INDEX "training_adaptations_ai_job_idx" ON "training_adaptations" USING btree ("ai_job_id") WHERE "training_adaptations"."ai_job_id" is not null;--> statement-breakpoint
ALTER TABLE "program_exercises" ADD CONSTRAINT "program_exercises_next_range" CHECK (("program_exercises"."next_weight_kg" is null or "program_exercises"."next_weight_kg" between 0 and 500) and ("program_exercises"."next_reps" is null or "program_exercises"."next_reps" between 1 and 100) and ("program_exercises"."next_duration_s" is null or "program_exercises"."next_duration_s" between 1 and 10800));--> statement-breakpoint
ALTER TABLE "program_exercises" ADD CONSTRAINT "program_exercises_next_set_at" CHECK (("program_exercises"."next_set_at" is null) = ("program_exercises"."next_weight_kg" is null and "program_exercises"."next_reps" is null and "program_exercises"."next_duration_s" is null));--> statement-breakpoint
CREATE POLICY "training_adaptations_select_own" ON "training_adaptations" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("training_adaptations"."user_id" = (select auth.uid()));