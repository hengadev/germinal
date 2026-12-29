/**
 * Closing and reopening a time from « Dates & séances ». Both act at once, on actions of their
 * own: the buttons sit among the fields of the tab but send another form, so nothing typed
 * goes with them, waits for them or is read again.
 */
import { tick, getContext, setContext } from 'svelte';
import { refreshAll } from '$app/navigation';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';
import { sending } from '#lib/utils/sending.svelte.ts';
import { dayOf } from '#lib/utils/event-time.ts';
import { hourOf, PARIS, shortDay } from '#lib/utils/french-dates.ts';
import type { Kind } from './programme.svelte';

/** A saved Seating, as shown beside its time. */
export interface ClosingRow {
	id: string;
	date: string;
	/** The time as typed in the tab, saved or not. */
	start: string;
	closedAt: Date | string | null;
	closedBy: string | null;
	ended: boolean;
	/** How many requests wait for it. */
	waiting: number;
}

/** « Fermée aux réservations par Camille Roussel, le 25 déc. à 18 h 40 », in Paris time. */
export function closedSentence(at: Date | string, by: string | null): string {
	return `Fermée aux réservations par ${by ?? 'l’équipe'}, le ${shortDay(dayOf(at, PARIS), false)} à ${hourOf(at, PARIS)}`;
}

export class SeatingClosing {
	/** The Seating whose button was pressed, until the answer. */
	#pressed = $state<string | null>(null);
	readonly forms: Record<'close' | 'reopen', { id: string; action: string; send: ReturnType<typeof sending> }>;

	constructor(
		prefix: string,
		toast: Pick<ToastState, 'success' | 'error'>,
		/** The saved Seatings of a meal, on these Days (all of them when none is named). */
		readonly rows: (dates: string[], kind: Kind) => ClosingRow[],
		readonly days: () => string[]
	) {
		const form = (name: 'close' | 'reopen', told: string) => ({
			id: `${prefix}-${name}`,
			action: `?/${name}Bookings`,
			send: sending({
				says: 'button',
				toast,
				before: ({ formData }) => {
					this.#pressed = String(formData.get('seatingId'));
				},
				// The page has no words of its own for this answer: it is only read again.
				done: ({ success }) => {
					toast.success(told, String(success));
					return false;
				},
				after: () => this.#readAgain(),
				failed: () => void refreshAll(),
				settled: () => (this.#pressed = null),
			}),
		});
		this.forms = {
			close: form('close', 'Séance fermée'),
			reopen: form('reopen', 'Réservations rouvertes'),
		};
	}

	/** The pressed button gives way to the other one, which takes the keyboard. */
	async #readAgain() {
		const id = this.#pressed;
		await refreshAll();
		await tick();
		if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-closing="${id}"]`)?.focus();
	}

	busy(form: 'close' | 'reopen', id: string): boolean {
		return this.forms[form].send.busy && this.#pressed === id;
	}
}

const KEY = Symbol('seating-closing');
export const setSeatingClosing = (closing: SeatingClosing) => setContext(KEY, closing);
/** None in « Menus & tarifs », which closes nothing. */
export const getSeatingClosing = () => getContext<SeatingClosing | undefined>(KEY);
