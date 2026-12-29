-- The addresses of the accounts in small letters, without the spaces around: the way the login
-- reads what is typed. Two accounts that differ by those alone keep theirs as they are, since an
-- address belongs to one account only. Run again, it finds nothing more to change.
-- The version before this one compares the address as it is typed: during the deploy, and for as
-- long as a rollback lasts, someone who types a capital is refused until they type a small letter.
UPDATE "users" SET "email" = lower(btrim("email"))
WHERE "email" <> lower(btrim("email"))
	AND lower(btrim("email")) NOT IN (
		SELECT lower(btrim("email")) FROM "users" GROUP BY 1 HAVING count(*) > 1
	);--> statement-breakpoint
-- Said in the log of the server, by their number alone: no address goes to a log.
DO $$
DECLARE
	shared integer;
BEGIN
	SELECT count(*) INTO shared FROM (
		SELECT 1 FROM "users" GROUP BY lower(btrim("email")) HAVING count(*) > 1
	) AS "twice";
	IF shared > 0 THEN
		RAISE WARNING '[0067] % address(es) belong to several accounts that differ by capitals or spaces only: left as they are', shared;
	END IF;
END $$;
