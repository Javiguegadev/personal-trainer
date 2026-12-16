CREATE TYPE "public"."health_platform" AS ENUM('apple_health', 'health_connect');--> statement-breakpoint
ALTER TYPE "public"."workout_input_method" ADD VALUE 'health_import';--> statement-breakpoint
ALTER TABLE "body_measurements" ADD COLUMN "source" "checkin_source" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "import_platform" "health_platform";--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "origin_name" text;--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_user_import_external_idx" ON "workouts" USING btree ("user_id","import_platform","external_id") WHERE "workouts"."external_id" is not null;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_import_fields" CHECK (("workouts"."external_id" is null) = ("workouts"."import_platform" is null) and ("workouts"."input_method"::text <> 'health_import' or "workouts"."external_id" is not null));--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_external_id_length" CHECK ("workouts"."external_id" is null or length("workouts"."external_id") between 1 and 128);--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_origin_name_length" CHECK ("workouts"."origin_name" is null or length("workouts"."origin_name") between 1 and 60);