import { sql } from 'drizzle-orm';

/**
 * What gift cards paid at the door for each Reservation, in minor units: the
 * net of the ledger's 'door' lines (negative when used, positive when
 * credited back). To select next to the columns of `reservations`.
 *
 * The outer column is written by hand: in a query on one table, Drizzle drops
 * the table's name, and a bare "id" would be the ledger's own.
 */
export const giftCardPaidAtDoor = sql<number>`(
	select coalesce(-sum(l.amount), 0)::int
	from gift_card_ledger l
	where l.reservation_id = reservations.id and l.reason = 'door'
)`;
