CREATE TYPE "public"."ai_job_status" AS ENUM('running', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."plan_kind" AS ENUM('meal', 'training');--> statement-breakpoint
CREATE TYPE "public"."planned_origin" AS ENUM('manual', 'menu', 'ai', 'professional');--> statement-breakpoint
CREATE TABLE "ai_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" "ai_job_status" DEFAULT 'running' NOT NULL,
	"step" text,
	"failure" text,
	"client_request_id" uuid NOT NULL,
	"input" jsonb NOT NULL,
	"snapshot" jsonb,
	"result" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_jobs_failure_when_failed" CHECK (("ai_jobs"."status" = 'failed') = ("ai_jobs"."failure" is not null)),
	CONSTRAINT "ai_jobs_finished_when_not_running" CHECK (("ai_jobs"."status" = 'running') = ("ai_jobs"."finished_at" is null))
);
--> statement-breakpoint
ALTER TABLE "ai_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "plan_containers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "plan_kind" NOT NULL,
	"origin" "planned_origin" NOT NULL,
	"ai_job_id" uuid,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_containers_origin" CHECK ("plan_containers"."origin" in ('menu', 'ai')),
	CONSTRAINT "plan_containers_job_only_ai" CHECK ("plan_containers"."origin" = 'ai' or "plan_containers"."ai_job_id" is null),
	CONSTRAINT "plan_containers_days" CHECK ("plan_containers"."to_date" >= "plan_containers"."from_date" and "plan_containers"."to_date" <= "plan_containers"."from_date" + 27)
);
--> statement-breakpoint
ALTER TABLE "plan_containers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "planned_meal_items" ADD COLUMN "container_id" uuid;--> statement-breakpoint
ALTER TABLE "planned_meal_items" ADD COLUMN "origin" "planned_origin" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD COLUMN "container_id" uuid;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD COLUMN "origin" "planned_origin" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "job_id" uuid;--> statement-breakpoint
ALTER TABLE "beta_invites" ADD COLUMN "lab" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_containers" ADD CONSTRAINT "plan_containers_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_containers" ADD CONSTRAINT "plan_containers_ai_job_id_ai_jobs_id_fk" FOREIGN KEY ("ai_job_id") REFERENCES "public"."ai_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_jobs_user_request_idx" ON "ai_jobs" USING btree ("user_id","client_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_jobs_one_running_idx" ON "ai_jobs" USING btree ("user_id","kind") WHERE "ai_jobs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "ai_jobs_user_created_idx" ON "ai_jobs" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ai_jobs_created_idx" ON "ai_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "plan_containers_user_to_date_idx" ON "plan_containers" USING btree ("user_id","to_date");--> statement-breakpoint
CREATE INDEX "plan_containers_ai_job_idx" ON "plan_containers" USING btree ("ai_job_id") WHERE "plan_containers"."ai_job_id" is not null;--> statement-breakpoint
ALTER TABLE "planned_meal_items" ADD CONSTRAINT "planned_meal_items_container_id_plan_containers_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."plan_containers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD CONSTRAINT "planned_workouts_container_id_plan_containers_id_fk" FOREIGN KEY ("container_id") REFERENCES "public"."plan_containers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_job_id_ai_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."ai_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_meal_items_container_idx" ON "planned_meal_items" USING btree ("container_id") WHERE "planned_meal_items"."container_id" is not null;--> statement-breakpoint
CREATE INDEX "planned_workouts_container_idx" ON "planned_workouts" USING btree ("container_id") WHERE "planned_workouts"."container_id" is not null;--> statement-breakpoint
CREATE INDEX "ai_usage_job_idx" ON "ai_usage" USING btree ("job_id") WHERE "ai_usage"."job_id" is not null;--> statement-breakpoint
CREATE POLICY "ai_jobs_select_own" ON "ai_jobs" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("ai_jobs"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "plan_containers_select_own" ON "plan_containers" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("plan_containers"."user_id" = (select auth.uid()));--> statement-breakpoint
UPDATE "planned_meal_items" SET "origin" = 'professional' WHERE "proposal_id" IS NOT NULL;--> statement-breakpoint
UPDATE "planned_workouts" SET "origin" = 'professional' WHERE "proposal_id" IS NOT NULL;--> statement-breakpoint