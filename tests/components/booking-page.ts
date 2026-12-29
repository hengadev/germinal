/**
 * What the page of a Reservation is given beside its money, for the tests that are about
 * something else: who the client is, and nothing about sending the Ticket.
 */
export const AROUND_A_BOOKING = {
	tags: [] as string[],
	guestKey: null as string | null,
	ticket: { resendable: false, ways: { email: null as string | null, sms: null as string | null }, lastSent: null as { at: string; by: string | null } | null },
};

/** The name in its two parts, which every Reservation of that page has. */
export const CLIENT_NAME = { firstName: 'Elio', lastName: 'Conti' };
