CREATE TYPE "public"."diet_origin" AS ENUM('plant', 'dairy_egg', 'fish', 'meat');--> statement-breakpoint
CREATE TYPE "public"."dish_variant" AS ENUM('balanced', 'high_protein', 'light', 'energy');--> statement-breakpoint
ALTER TYPE "public"."food_origin" ADD VALUE 'dish';--> statement-breakpoint
CREATE TABLE "dish_variants" (
	"dish_id" uuid NOT NULL,
	"variant" "dish_variant" NOT NULL,
	"food_id" uuid NOT NULL,
	CONSTRAINT "dish_variants_dish_id_variant_pk" PRIMARY KEY("dish_id","variant"),
	CONSTRAINT "dish_variants_food_id_unique" UNIQUE("food_id")
);
--> statement-breakpoint
ALTER TABLE "dish_variants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dishes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name_es" text NOT NULL,
	"name_en" text NOT NULL,
	"steps_es" text[] NOT NULL,
	"steps_en" text[] NOT NULL,
	"meal_types" "meal_type"[] NOT NULL,
	"diets" text[] NOT NULL,
	"allergens" text[] DEFAULT '{}'::text[] NOT NULL,
	"prep_minutes" smallint NOT NULL,
	"pregnancy_avoid" boolean DEFAULT false NOT NULL,
	"source" text NOT NULL,
	"version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dishes_key_unique" UNIQUE("key"),
	CONSTRAINT "dishes_prep_minutes_range" CHECK ("dishes"."prep_minutes" between 1 and 240),
	CONSTRAINT "dishes_steps" CHECK (cardinality("dishes"."steps_es") >= 1 and cardinality("dishes"."steps_es") = cardinality("dishes"."steps_en")),
	CONSTRAINT "dishes_meal_types" CHECK (cardinality("dishes"."meal_types") >= 1),
	CONSTRAINT "dishes_diets" CHECK ("dishes"."diets" <@ array['omnivore', 'pescatarian', 'vegetarian', 'vegan']::text[]),
	CONSTRAINT "dishes_allergens" CHECK ("dishes"."allergens" <@ array['en:gluten', 'en:crustaceans', 'en:eggs', 'en:fish', 'en:peanuts', 'en:soybeans', 'en:milk', 'en:nuts', 'en:celery', 'en:mustard', 'en:sesame-seeds', 'en:sulphur-dioxide-and-sulphites', 'en:lupin', 'en:molluscs']::text[])
);
--> statement-breakpoint
ALTER TABLE "dishes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "foods" DROP CONSTRAINT "foods_owner_matches_origin";--> statement-breakpoint
ALTER TABLE "foods" DROP CONSTRAINT "foods_recipe_fields";--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "diet_origin" "diet_origin";--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "allergens_curated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "dish_variants" ADD CONSTRAINT "dish_variants_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dish_variants" ADD CONSTRAINT "dish_variants_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_source_knowledge_sources_id_fk" FOREIGN KEY ("source") REFERENCES "public"."knowledge_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_owner_matches_origin" CHECK (("foods"."owner_id" is null) = ("foods"."origin"::text in ('catalog', 'off', 'dish')));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_recipe_fields" CHECK (("foods"."recipe_servings" is not null) = ("foods"."origin"::text in ('recipe', 'dish')) and ("foods"."recipe_servings" is null or "foods"."recipe_servings" between 1 and 20) and ("foods"."recipe_total" is null or ("foods"."recipe_servings" is not null and "foods"."recipe_total" between 1 and 20000)));--> statement-breakpoint
CREATE POLICY "dish_variants_select_all" ON "dish_variants" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "dishes_select_all" ON "dishes" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
ALTER POLICY "recipe_ingredients_select_own" ON "recipe_ingredients" TO authenticated USING (exists (select 1 from "foods" r where r.id = "recipe_ingredients"."recipe_id" and (r.owner_id is null or r.owner_id = (select auth.uid()))));