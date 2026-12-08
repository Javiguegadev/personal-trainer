CREATE TYPE "public"."pro_link_status" AS ENUM('pending', 'active', 'ended');--> statement-breakpoint
CREATE TYPE "public"."pro_status" AS ENUM('pending', 'approved', 'rejected', 'suspended');--> statement-breakpoint
CREATE TABLE "pro_link_codes" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pro_link_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pro_link_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"detail" jsonb,
	CONSTRAINT "pro_link_events_kind" CHECK ("pro_link_events"."kind" in ('requested', 'accepted', 'scope_changed', 'ended', 'proposal_sent', 'proposal_accepted', 'proposal_rejected', 'proposal_withdrawn', 'proposal_expired'))
);
--> statement-breakpoint
ALTER TABLE "pro_link_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pro_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"pro_id" uuid NOT NULL,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "pro_link_status" DEFAULT 'pending' NOT NULL,
	"client_label" text NOT NULL,
	"consent_version" text,
	"accepted_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"ended_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pro_links_scopes" CHECK (cardinality("pro_links"."scopes") <= 2 and "pro_links"."scopes" <@ array['nutrition', 'training']::text[] and ("pro_links"."status" <> 'pending' or cardinality("pro_links"."scopes") = 0) and ("pro_links"."status" <> 'active' or cardinality("pro_links"."scopes") >= 1)),
	CONSTRAINT "pro_links_accepted" CHECK ("pro_links"."status" <> 'active' or ("pro_links"."accepted_at" is not null and "pro_links"."consent_version" is not null)),
	CONSTRAINT "pro_links_ended" CHECK (("pro_links"."status" = 'ended') = ("pro_links"."ended_at" is not null and "pro_links"."ended_by" in ('client', 'pro', 'system'))),
	CONSTRAINT "pro_links_label_length" CHECK (char_length("pro_links"."client_label") between 1 and 40),
	CONSTRAINT "pro_links_not_self" CHECK ("pro_links"."client_id" <> "pro_links"."pro_id")
);
--> statement-breakpoint
ALTER TABLE "pro_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "professional_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"professions" text[] NOT NULL,
	"full_name" text NOT NULL,
	"registry_body" text,
	"registry_no" text,
	"country" char(2) NOT NULL,
	"status" "pro_status" DEFAULT 'pending' NOT NULL,
	"status_reason" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"wrong_codes" integer DEFAULT 0 NOT NULL,
	"wrong_codes_since" timestamp with time zone,
	CONSTRAINT "professional_profiles_professions" CHECK (cardinality("professional_profiles"."professions") between 1 and 2 and "professional_profiles"."professions" <@ array['nutrition', 'training']::text[]),
	CONSTRAINT "professional_profiles_country" CHECK ("professional_profiles"."country" = 'ES'),
	CONSTRAINT "professional_profiles_text_lengths" CHECK (char_length("professional_profiles"."full_name") between 3 and 120 and coalesce(char_length("professional_profiles"."registry_body"), 0) <= 120 and coalesce(char_length("professional_profiles"."registry_no"), 0) <= 40 and coalesce(char_length("professional_profiles"."status_reason"), 0) <= 500),
	CONSTRAINT "professional_profiles_wrong_codes" CHECK ("professional_profiles"."wrong_codes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "professional_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pro_link_codes" ADD CONSTRAINT "pro_link_codes_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_link_events" ADD CONSTRAINT "pro_link_events_link_id_pro_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."pro_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_links" ADD CONSTRAINT "pro_links_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pro_links" ADD CONSTRAINT "pro_links_pro_id_professional_profiles_user_id_fk" FOREIGN KEY ("pro_id") REFERENCES "public"."professional_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_profiles" ADD CONSTRAINT "professional_profiles_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pro_link_codes_hash_idx" ON "pro_link_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "pro_link_events_link_at_idx" ON "pro_link_events" USING btree ("link_id","at");--> statement-breakpoint
CREATE INDEX "pro_links_pro_status_idx" ON "pro_links" USING btree ("pro_id","status");--> statement-breakpoint
CREATE INDEX "pro_links_client_status_idx" ON "pro_links" USING btree ("client_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "pro_links_open_pair_idx" ON "pro_links" USING btree ("client_id","pro_id") WHERE "pro_links"."status" <> 'ended';--> statement-breakpoint
CREATE UNIQUE INDEX "pro_links_active_nutrition_idx" ON "pro_links" USING btree ("client_id") WHERE "pro_links"."status" = 'active' and 'nutrition' = any("pro_links"."scopes");--> statement-breakpoint
CREATE UNIQUE INDEX "pro_links_active_training_idx" ON "pro_links" USING btree ("client_id") WHERE "pro_links"."status" = 'active' and 'training' = any("pro_links"."scopes");--> statement-breakpoint
CREATE POLICY "pro_link_codes_select_own" ON "pro_link_codes" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("pro_link_codes"."client_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "pro_link_events_select_own" ON "pro_link_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (select 1 from pro_links l where l.id = "pro_link_events"."link_id" and (l.client_id = (select auth.uid()) or l.pro_id = (select auth.uid()))));--> statement-breakpoint
CREATE POLICY "pro_links_select_own" ON "pro_links" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("pro_links"."client_id" = (select auth.uid()) or "pro_links"."pro_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "professional_profiles_select_own" ON "professional_profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("professional_profiles"."user_id" = (select auth.uid()));