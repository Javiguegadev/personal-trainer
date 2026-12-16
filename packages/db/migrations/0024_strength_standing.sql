CREATE TABLE "strength_cohorts" (
	"exercise_id" uuid NOT NULL,
	"sex" "sex" NOT NULL,
	"n" integer NOT NULL,
	"quantiles" jsonb,
	"includes_synthetic" boolean NOT NULL,
	"computed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "strength_cohorts_exercise_id_sex_pk" PRIMARY KEY("exercise_id","sex"),
	CONSTRAINT "strength_cohorts_sex" CHECK ("strength_cohorts"."sex" <> 'other'),
	CONSTRAINT "strength_cohorts_n" CHECK ("strength_cohorts"."n" >= 0),
	CONSTRAINT "strength_cohorts_min" CHECK ("strength_cohorts"."n" >= 50 or "strength_cohorts"."quantiles" is null)
);
--> statement-breakpoint
ALTER TABLE "strength_cohorts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "strength_references" (
	"exercise_id" uuid NOT NULL,
	"sex" "sex" NOT NULL,
	"age_band" text NOT NULL,
	"quantiles" jsonb NOT NULL,
	"source" text NOT NULL,
	"version" text NOT NULL,
	"anchor_exercise_id" uuid,
	"ratio" numeric(4, 3),
	"approximate" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "strength_references_exercise_id_sex_age_band_pk" PRIMARY KEY("exercise_id","sex","age_band"),
	CONSTRAINT "strength_references_sex" CHECK ("strength_references"."sex" <> 'other'),
	CONSTRAINT "strength_references_age_band" CHECK ("strength_references"."age_band" in ('18-29', '30-39', '40-49', '50-59', '60+')),
	CONSTRAINT "strength_references_derived" CHECK (("strength_references"."anchor_exercise_id" is null and "strength_references"."ratio" is null) or ("strength_references"."anchor_exercise_id" is not null and "strength_references"."ratio" between 0.05 and 2.5))
);
--> statement-breakpoint
ALTER TABLE "strength_references" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "compare_strength" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "strength_group" "sex";--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "synthetic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "strength_cohorts" ADD CONSTRAINT "strength_cohorts_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strength_references" ADD CONSTRAINT "strength_references_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strength_references" ADD CONSTRAINT "strength_references_source_knowledge_sources_id_fk" FOREIGN KEY ("source") REFERENCES "public"."knowledge_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strength_references" ADD CONSTRAINT "strength_references_anchor_exercise_id_exercises_id_fk" FOREIGN KEY ("anchor_exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_strength_group" CHECK ("profiles"."strength_group" is null or "profiles"."strength_group" <> 'other');--> statement-breakpoint
CREATE POLICY "strength_cohorts_select_all" ON "strength_cohorts" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "strength_references_select_all" ON "strength_references" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);