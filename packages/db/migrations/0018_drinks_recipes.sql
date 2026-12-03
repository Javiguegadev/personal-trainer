ALTER TYPE "public"."food_origin" ADD VALUE 'recipe';--> statement-breakpoint
CREATE TABLE "recipe_ingredients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"recipe_id" uuid NOT NULL,
	"food_id" uuid,
	"serving_id" uuid,
	"servings" numeric(4, 2),
	"serving_label" text,
	"quantity" numeric(6, 1) NOT NULL,
	"quantity_unit" "quantity_unit" NOT NULL,
	"label" text NOT NULL,
	"kcal" numeric(7, 2) NOT NULL,
	"protein_g" numeric(7, 2) NOT NULL,
	"carbs_g" numeric(7, 2) NOT NULL,
	"fat_g" numeric(7, 2) NOT NULL,
	"fiber_g" numeric(7, 2),
	"sort" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_ingredients_quantity_range" CHECK ("recipe_ingredients"."quantity" between 1 and 2000),
	CONSTRAINT "recipe_ingredients_nutrients_non_negative" CHECK ("recipe_ingredients"."kcal" >= 0 and "recipe_ingredients"."protein_g" >= 0 and "recipe_ingredients"."carbs_g" >= 0 and "recipe_ingredients"."fat_g" >= 0 and ("recipe_ingredients"."fiber_g" is null or "recipe_ingredients"."fiber_g" >= 0))
);
--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "density_g_ml" numeric(4, 3);--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "recipe_servings" smallint;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "recipe_total" numeric(7, 1);--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_id_foods_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_serving_id_food_servings_id_fk" FOREIGN KEY ("serving_id") REFERENCES "public"."food_servings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_ingredients_recipe_idx" ON "recipe_ingredients" USING btree ("recipe_id","sort");--> statement-breakpoint
CREATE INDEX "recipe_ingredients_food_idx" ON "recipe_ingredients" USING btree ("food_id");--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_density_range" CHECK ("foods"."density_g_ml" is null or "foods"."density_g_ml" between 0.5 and 2);--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_recipe_fields" CHECK (("foods"."recipe_servings" is not null) = ("foods"."origin"::text = 'recipe') and ("foods"."recipe_servings" is null or "foods"."recipe_servings" between 1 and 20) and ("foods"."recipe_total" is null or ("foods"."recipe_servings" is not null and "foods"."recipe_total" between 1 and 20000)));--> statement-breakpoint
CREATE POLICY "recipe_ingredients_select_own" ON "recipe_ingredients" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (select 1 from "foods" r where r.id = "recipe_ingredients"."recipe_id" and r.owner_id = (select auth.uid())));