CREATE TABLE "meal_photos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"meal_type" "meal_type" NOT NULL,
	"width" smallint NOT NULL,
	"height" smallint NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meal_photos_size" CHECK ("meal_photos"."width" > 0 and "meal_photos"."height" > 0),
	CONSTRAINT "meal_photos_bytes_range" CHECK ("meal_photos"."bytes" between 1 and 1000000)
);
--> statement-breakpoint
ALTER TABLE "meal_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "keep_meal_photos" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "meal_photos" ADD CONSTRAINT "meal_photos_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_photos_user_date_idx" ON "meal_photos" USING btree ("user_id","local_date");--> statement-breakpoint
CREATE POLICY "meal_photos_select_own" ON "meal_photos" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("meal_photos"."user_id" = (select auth.uid()));