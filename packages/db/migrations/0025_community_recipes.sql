CREATE TYPE "public"."community_status" AS ENUM('published', 'in_review', 'removed');--> statement-breakpoint
CREATE TYPE "public"."report_reason" AS ENUM('inappropriate', 'spam', 'dangerous', 'false_data', 'other');--> statement-breakpoint
CREATE TYPE "public"."report_resolution" AS ENUM('restored', 'removed');--> statement-breakpoint
CREATE TABLE "published_recipes" (
	"food_id" uuid PRIMARY KEY NOT NULL,
	"author_id" uuid NOT NULL,
	"description" text,
	"steps" text,
	"meal_types" "meal_type"[] DEFAULT '{}'::meal_type[] NOT NULL,
	"declared_diet" text,
	"prep_minutes" smallint,
	"status" "community_status" DEFAULT 'published' NOT NULL,
	"removed_reason" text,
	"removed_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "published_recipes_texts" CHECK (("published_recipes"."description" is null or char_length("published_recipes"."description") <= 500) and ("published_recipes"."steps" is null or char_length("published_recipes"."steps") <= 2000)),
	CONSTRAINT "published_recipes_declared_diet" CHECK ("published_recipes"."declared_diet" is null or "published_recipes"."declared_diet" in ('vegetarian', 'vegan')),
	CONSTRAINT "published_recipes_prep_minutes" CHECK ("published_recipes"."prep_minutes" is null or "published_recipes"."prep_minutes" between 1 and 240),
	CONSTRAINT "published_recipes_removed" CHECK (("published_recipes"."status" = 'removed') = ("published_recipes"."removed_at" is not null and "published_recipes"."removed_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "published_recipes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recipe_ratings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"food_id" uuid,
	"dish_id" uuid,
	"stars" smallint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_ratings_target" CHECK (num_nonnulls("recipe_ratings"."food_id", "recipe_ratings"."dish_id") = 1),
	CONSTRAINT "recipe_ratings_stars" CHECK ("recipe_ratings"."stars" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "recipe_ratings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recipe_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_id" uuid NOT NULL,
	"food_id" uuid NOT NULL,
	"reason" "report_reason" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolution" "report_resolution",
	CONSTRAINT "recipe_reports_note" CHECK ("recipe_reports"."note" is null or char_length("recipe_reports"."note") <= 300),
	CONSTRAINT "recipe_reports_resolved" CHECK (("recipe_reports"."resolved_at" is null) = ("recipe_reports"."resolution" is null))
);
--> statement-breakpoint
ALTER TABLE "recipe_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "public_alias" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "public_alias_key" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "alias_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "based_on_recipe_id" uuid;--> statement-breakpoint
ALTER TABLE "published_recipes" ADD CONSTRAINT "published_recipes_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_recipes" ADD CONSTRAINT "published_recipes_author_id_profiles_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ratings" ADD CONSTRAINT "recipe_ratings_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ratings" ADD CONSTRAINT "recipe_ratings_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ratings" ADD CONSTRAINT "recipe_ratings_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_reports" ADD CONSTRAINT "recipe_reports_reporter_id_profiles_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_reports" ADD CONSTRAINT "recipe_reports_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "published_recipes_status_published_idx" ON "published_recipes" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "published_recipes_author_idx" ON "published_recipes" USING btree ("author_id","published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_ratings_user_food_key" ON "recipe_ratings" USING btree ("user_id","food_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_ratings_user_dish_key" ON "recipe_ratings" USING btree ("user_id","dish_id");--> statement-breakpoint
CREATE INDEX "recipe_ratings_food_idx" ON "recipe_ratings" USING btree ("food_id") WHERE "recipe_ratings"."food_id" is not null;--> statement-breakpoint
CREATE INDEX "recipe_ratings_dish_idx" ON "recipe_ratings" USING btree ("dish_id") WHERE "recipe_ratings"."dish_id" is not null;--> statement-breakpoint
CREATE INDEX "recipe_ratings_user_updated_idx" ON "recipe_ratings" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_reports_reporter_food_key" ON "recipe_reports" USING btree ("reporter_id","food_id");--> statement-breakpoint
CREATE INDEX "recipe_reports_open_idx" ON "recipe_reports" USING btree ("food_id") WHERE "recipe_reports"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "recipe_reports_reporter_created_idx" ON "recipe_reports" USING btree ("reporter_id","created_at");--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_based_on_recipe_id_foods_id_fk" FOREIGN KEY ("based_on_recipe_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_public_alias_key_key" UNIQUE("public_alias_key");--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_public_alias" CHECK (("profiles"."public_alias" is null) = ("profiles"."public_alias_key" is null) and ("profiles"."public_alias" is null or char_length("profiles"."public_alias") between 3 and 24));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_based_on_recipe" CHECK ("foods"."based_on_recipe_id" is null or "foods"."origin"::text = 'recipe');--> statement-breakpoint
CREATE POLICY "published_recipes_select_visible" ON "published_recipes" AS PERMISSIVE FOR SELECT TO "authenticated" USING (("published_recipes"."status" = 'published' and "published_recipes"."withdrawn_at" is null) or "published_recipes"."author_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "recipe_ratings_select_own" ON "recipe_ratings" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("recipe_ratings"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "recipe_reports_select_own" ON "recipe_reports" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("recipe_reports"."reporter_id" = (select auth.uid()));--> statement-breakpoint
ALTER POLICY "food_servings_select_all" ON "food_servings" TO authenticated USING (exists (select 1 from "foods" f where f.id = "food_servings"."food_id" and (f.owner_id is null or f.owner_id = (select auth.uid()) or exists (select 1 from published_recipes p where p.food_id = f.id and p.status = 'published' and p.withdrawn_at is null))));--> statement-breakpoint
ALTER POLICY "foods_select_all" ON "foods" TO authenticated USING ("foods"."owner_id" is null or "foods"."owner_id" = (select auth.uid()) or exists (select 1 from published_recipes p where p.food_id = foods.id and p.status = 'published' and p.withdrawn_at is null));--> statement-breakpoint
ALTER POLICY "recipe_ingredients_select_own" ON "recipe_ingredients" TO authenticated USING (exists (select 1 from "foods" r where r.id = "recipe_ingredients"."recipe_id" and (r.owner_id is null or r.owner_id = (select auth.uid()) or exists (select 1 from published_recipes p where p.food_id = r.id and p.status = 'published' and p.withdrawn_at is null))));