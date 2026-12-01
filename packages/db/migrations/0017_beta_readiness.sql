CREATE TABLE "apple_tokens" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"refresh_token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "apple_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "beta_invites" (
	"email" text PRIMARY KEY NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "beta_invites_email_lower" CHECK ("beta_invites"."email" = lower("beta_invites"."email")),
	CONSTRAINT "beta_invites_note_length" CHECK (char_length("beta_invites"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "beta_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "apple_tokens" ADD CONSTRAINT "apple_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_created_idx" ON "ai_usage" USING btree ("created_at");