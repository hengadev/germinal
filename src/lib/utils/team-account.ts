/**
 * An account of the team, as Équipe > Staff and Équipe > Admin show it, and what its form asks
 * for: the page reads it before sending, the server when it receives.
 */
import { NAME_PART_MAX_LENGTH } from './person-name.ts';

/** The two lists, whose routes are twins: `/api/admin/team/staff` and `/api/admin/team/admin`. */
export type TeamList = 'staff' | 'admin';

export interface TeamAccount {
	id: string;
	email: string;
	firstName: string;
	lastName: string;
	phone: string | null;
	role: string;
	createdAt: Date | string;
	/** Nobody has chosen its password yet: whether the last invitation still works. */
	invitation: 'waiting' | 'expired' | null;
	/** Null for an account that works. */
	deactivatedAt: Date | string | null;
	/** What a deactivated account was. Null: it was deactivated before this was kept. */
	formerRole: string | null;
	/** The Events to come of a deactivation's question, « Table d’hiver, ce soir ». */
	eventsToCome: string[];
}

/** An account whose address is wanted for a new one, and that can come back instead. */
export type SleepingAccount = Pick<TeamAccount, 'id' | 'firstName' | 'lastName' | 'formerRole'>;

export interface TypedAccount {
	firstName: string;
	lastName: string;
	email: string;
	phone: string;
}

export interface FieldProblem {
	field: keyof TypedAccount;
	error: string;
}

/** The first field that is missing. Whether the address can be right, only the server says. */
export function missingField({ firstName, lastName, email }: TypedAccount): FieldProblem | null {
	const wrong = (name: string) => !name.trim() || name.trim().length > NAME_PART_MAX_LENGTH;
	if (wrong(firstName)) return { field: 'firstName', error: 'Le prénom est requis (1-100 caractères)' };
	if (wrong(lastName)) return { field: 'lastName', error: 'Le nom est requis (1-100 caractères)' };
	if (!email.trim()) return { field: 'email', error: 'L’email est requis' };
	return null;
}

/** « Nora est dans l’équipe de Table d’hiver, ce soir. »; empty when nothing is to come. */
export function eventsSentence(firstName: string, eventsToCome: string[]): string {
	if (eventsToCome.length === 0) return '';
	const last = eventsToCome.at(-1);
	const before = eventsToCome.slice(0, -1).join(', de ');
	return `${firstName} est dans l’équipe de ${before ? `${before}, et de ${last}` : last}.`;
}
