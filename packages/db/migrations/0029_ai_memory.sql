CREATE TYPE "public"."memory_category" AS ENUM('food', 'training', 'schedule', 'other');--> statement-breakpoint
CREATE TYPE "public"."memory_source" AS ENUM('assistant', 'meal_plan', 'workout_program', 'pattern');--> statement-breakpoint
CREATE TYPE "public"."memory_status" AS ENUM('proposed', 'active', 'dismissed');--> statement-breakpoint
CREATE TABLE "user_memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category" "memory_category" NOT NULL,
	"text" text,
	"source" "memory_source" NOT NULL,
	"pattern_key" text,
	"text_hash" text NOT NULL,
	"status" "memory_status" DEFAULT 'proposed' NOT NULL,
	"edited" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "user_memories_text_unless_dismissed" CHECK (("user_memories"."status" = 'dismissed') = ("user_memories"."text" is null)),
	CONSTRAINT "user_memories_text_length" CHECK ("user_memories"."text" is null or char_length("user_memories"."text") between 1 and 120),
	CONSTRAINT "user_memories_pattern_key" CHECK (("user_memories"."source" = 'pattern') = ("user_memories"."pattern_key" is not null)),
	CONSTRAINT "user_memories_decided_unless_proposed" CHECK (("user_memories"."status" = 'proposed') = ("user_memories"."decided_at" is null))
);
--> statement-breakpoint
ALTER TABLE "user_memories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "memory_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_memories" ADD CONSTRAINT "user_memories_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_memories_user_hash_idx" ON "user_memories" USING btree ("user_id","text_hash");--> statement-breakpoint
CREATE INDEX "user_memories_user_status_idx" ON "user_memories" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "user_memories_proposed_created_idx" ON "user_memories" USING btree ("created_at") WHERE "user_memories"."status" = 'proposed';--> statement-breakpoint
CREATE POLICY "user_memories_select_own" ON "user_memories" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("user_memories"."user_id" = (select auth.uid()));