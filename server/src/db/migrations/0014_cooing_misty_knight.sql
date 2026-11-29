ALTER TABLE "conventions" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "start_line" integer;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "end_line" integer;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "commit_sha" text;--> statement-breakpoint
UPDATE "conventions" SET "status" = CASE WHEN "accepted" THEN 'accepted' ELSE 'pending' END;--> statement-breakpoint
ALTER TABLE "conventions" DROP COLUMN "accepted";--> statement-breakpoint
ALTER TABLE "conventions" ADD CONSTRAINT "conventions_status_check" CHECK ("conventions"."status" in ('pending', 'accepted', 'rejected'));