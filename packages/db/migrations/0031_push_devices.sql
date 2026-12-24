CREATE TYPE "public"."push_platform" AS ENUM('ios', 'android');--> statement-breakpoint
CREATE TABLE "push_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"platform" "push_platform" NOT NULL,
	"locale" text NOT NULL,
	"time_zone" text NOT NULL,
	"proposal" boolean NOT NULL,
	"ready" boolean NOT NULL,
	"quiet_start" smallint,
	"quiet_end" smallint,
	"last_ticket_id" text,
	"last_proposal_push_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_devices_token_unique" UNIQUE("token"),
	CONSTRAINT "push_devices_locale" CHECK ("push_devices"."locale" in ('es', 'en')),
	CONSTRAINT "push_devices_kind" CHECK ("push_devices"."proposal" or "push_devices"."ready"),
	CONSTRAINT "push_devices_quiet" CHECK (case when "push_devices"."quiet_start" is null or "push_devices"."quiet_end" is null then "push_devices"."quiet_start" is null and "push_devices"."quiet_end" is null else "push_devices"."quiet_start" between 0 and 1439 and "push_devices"."quiet_end" between 0 and 1439 and "push_devices"."quiet_start" <> "push_devices"."quiet_end" end)
);
--> statement-breakpoint
ALTER TABLE "push_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_devices_user_idx" ON "push_devices" USING btree ("user_id");