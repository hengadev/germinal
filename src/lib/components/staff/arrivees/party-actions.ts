/** What can be done to a party besides letting it in: on its card, or in the card's ⋮. */
import type { Component } from 'svelte';
import type { StaffColleague } from '#lib/server/services/staff-portal.ts';

export interface PartyAction {
	label: string;
	/** For the button of the card, which is read without the card around it. */
	fullLabel?: string;
	icon: Component<{ class?: string; 'aria-hidden'?: 'true' }>;
	/** A link rather than something to do: the phone's own way to call. */
	href?: string;
	run?: () => void;
	/** Whether it opens something that takes the focus. */
	opens?: boolean;
	danger?: boolean;
}

/** The buttons of the card's row share its width, as many as fit. */
export const ROW_BUTTON =
	'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 text-base font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60';

/** For someone who only lets in with a Ticket: who to send a Guest without one to. */
export function noTicketLabel(colleague: StaffColleague | null): string {
	return `Sans billet : demandez à ${colleague ? `${colleague.firstName} (${colleague.staffRoleName})` : 'un administrateur'}.`;
}
