/**
 * The kinds of emails that the app sends through its queue, and what each is called in the admin:
 * on a row, in a filter, in the Journal. A new kind gets its name here first: `queueEmail` takes
 * no other.
 */
export const EMAIL_KINDS = {
	ticket_confirmation: 'Billet',
	event_reminder: 'Rappel avant l’événement',
	reservation_modified: 'Réservation modifiée',
	reservation_cancelled: 'Réservation annulée',
	reservation_refunded: 'Remboursement',
	thank_you: 'Remerciement',
	contact_notification: 'Liste d’attente',
	waitlist_ended: 'Fin d’attente',
	gift_card: 'Carte cadeau',
	gift_card_receipt: 'Reçu d’une carte cadeau',
	newsletter_confirmation: 'Inscription à la newsletter',
	staff_invite: 'Invitation Staff',
	admin_invite: 'Invitation administrateur',
	staff_password_reset: 'Mot de passe Staff',
	admin_password_reset: 'Mot de passe administrateur',
	account_address_changed: 'Changement d’adresse d’un compte',
	staff_assignment: 'Affectation à un événement',
	task_assignment: 'Nouvelle tâche',
	dispute_alert: 'Alerte de litige',
} as const;

export type EmailKind = keyof typeof EMAIL_KINDS;

export const isEmailKind = (type: unknown): type is EmailKind => typeof type === 'string' && Object.hasOwn(EMAIL_KINDS, type);

/** The name of a kind; that of any email for one that the app no longer sends. */
export const emailKindFr = (type: unknown): string => (isEmailKind(type) ? EMAIL_KINDS[type] : 'Email');

/** What became of an email of the queue. */
export const EMAIL_STATES = {
	pending: 'En attente',
	sending: 'Envoi en cours',
	sent: 'Envoyé',
	failed: 'Non parti',
	settled: 'Réglé',
} as const;

export type EmailState = keyof typeof EMAIL_STATES;

export const isEmailState = (status: string): status is EmailState => Object.hasOwn(EMAIL_STATES, status);
