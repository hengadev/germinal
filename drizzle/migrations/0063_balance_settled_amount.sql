ALTER TABLE "reservations" ADD COLUMN "balance_settled_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "balance_kept_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "balance_kept_gift_card_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_balance_settled_amount_check" CHECK (balance_settled_amount >= 0);--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_balance_kept_check" CHECK (balance_kept_amount between 0 and balance_settled_amount and balance_kept_gift_card_amount >= 0);--> statement-breakpoint
-- A Balance settled before this column: the terminal took what the gift
-- cards used at the door (negative ledger lines) had not paid.
UPDATE "reservations" SET "balance_settled_amount" = GREATEST(0, "balance_amount" + COALESCE((
	SELECT SUM(l."amount") FROM "gift_card_ledger" l
	WHERE l."reservation_id" = "reservations"."id" AND l."reason" = 'door'
), 0))
WHERE "balance_settled_at" IS NOT NULL;
