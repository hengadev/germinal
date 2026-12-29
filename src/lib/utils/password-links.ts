/**
 * The two links that lead to the choice of a password: the invitation, for an account whose
 * password nobody has chosen yet, and the link for a new one. How long each works, for the
 * server that makes it and for every text that says it.
 */
export type PasswordLink = 'invitation' | 'password';

export const LINK_LASTS = {
	/** Sent on a Friday evening, it is still good for whoever reads their emails on Monday. */
	invitation: { hours: 7 * 24, said: '7 jours' },
	password: { hours: 24, said: '24 heures' },
} as const satisfies Record<PasswordLink, { hours: number; said: string }>;
