CREATE TYPE "public"."body_area" AS ENUM('neck', 'shoulder', 'elbow', 'wrist_hand', 'lower_back', 'hip', 'knee', 'ankle_foot');--> statement-breakpoint
ALTER TYPE "public"."program_origin" ADD VALUE 'ai';--> statement-breakpoint
ALTER TABLE "training_profiles" ADD COLUMN "injury_areas" "body_area"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "load_areas" "body_area"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_programs" ADD COLUMN "ai_job_id" uuid;--> statement-breakpoint
ALTER TABLE "workout_programs" ADD CONSTRAINT "workout_programs_ai_job_id_ai_jobs_id_fk" FOREIGN KEY ("ai_job_id") REFERENCES "public"."ai_jobs"("id") ON DELETE set null ON UPDATE no action;