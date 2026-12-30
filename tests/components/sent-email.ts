/** One row of « Emails envoyés », as the server gives it. */
export const sentEmail = (id: string, more: object = {}) => ({
	id,
	name: 'Billet',
	recipient: `${id}@example.com`,
	subject: `Billet ${id}`,
	state: 'sent',
	mayHaveLeft: false,
	tries: 1,
	createdAt: '2026-10-01T10:00:00.000Z',
	lastAttemptAt: '2026-10-01T10:01:00.000Z',
	sentAt: '2026-10-01T10:01:00.000Z',
	why: null,
	reservation: null as string | null,
	again: null as object | null,
	...more
});

/** One that did not leave, and what can be done of it. */
export const failedEmail = (id: string, again: object = {}, more: object = {}) =>
	sentEmail(id, {
		state: 'failed',
		tries: 3,
		sentAt: null,
		why: 'L’adresse n’est pas valide.',
		reservation: '/admin/reservations/r1',
		again: {
			id, version: 3, kind: 'ticket_confirmation', name: 'Billet', to: `${id}@example.com`, about: 'Table d’hiver · Alice Fontaine',
			why: 'L’adresse n’est pas valide.', mayHaveLeft: false, blocked: null, correction: 'reservation', opensTicket: true,
			open: { href: '/admin/reservations/r1', label: 'Ouvrir la réservation' }, ...again
		},
		...more
	});

export const sentEmails = (...emails: object[]) => ({ data: { emails, total: emails.length, filters: { status: '', type: '' } } });
