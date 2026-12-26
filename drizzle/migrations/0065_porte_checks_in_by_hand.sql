-- The starting role Porte may let in a Guest who has no Ticket at hand. An
-- Admin can rename a role: this one is known by its permissions, still those
-- of 0041 (no migration has changed them since), whatever their order. The six
-- starting roles were made together, before any other: a role that an Admin
-- made with the same permissions is left alone.
UPDATE "staff_roles"
SET "permissions" = ARRAY['tasks','guest_list','scan_check_in','manual_check_in','move','walk_in'],
	"updated_at" = now()
WHERE "permissions" @> ARRAY['tasks','guest_list','scan_check_in','move','walk_in']
	AND "permissions" <@ ARRAY['tasks','guest_list','scan_check_in','move','walk_in']
	AND "created_at" = (SELECT min("created_at") FROM "staff_roles");
