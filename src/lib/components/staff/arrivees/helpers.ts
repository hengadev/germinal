/**
 * Shared bits of the Arrivées screen: display helpers over the
 * permission-shaped party rows.
 */
import { balanceToCollect, paidOnSite } from '#lib/utils/balance-due.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { searchScore, searchTerms } from '#lib/utils/fuzzy-search.ts';
import type { DayGuestList, DayGuestParty, DayGuestSeating } from '#lib/server/services/day-guest-list.ts';
import type { ScanMeal } from '#lib/components/staff/scanner/types.ts';

export type ArriveesFields = { guestList: boolean; dietary: boolean; contact: boolean };

/** A Seating's start, the way the door says it: « 12 h 00 », « 20 h 30 ». */
export function seatingTime(seating: Pick<DayGuestSeating, 'startTime'>, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('fr-FR', {
		hour: 'numeric',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone,
	}).formatToParts(new Date(seating.startTime));
	const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
	const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
	return `${Number(hour)} h ${minute}`;
}

/** « 34 » or « 34 / 32 » (over capacity when booked exceeds it). */
export function capacityLabel(seating: DayGuestSeating): { text: string; over: boolean } {
	if (seating.totalCapacity === null) return { text: `${seating.booked}`, over: false };
	return {
		text: `${seating.booked} / ${seating.totalCapacity}`,
		over: seating.booked > seating.totalCapacity,
	};
}

/** What is left of a Seating, for whoever moves a party there; empty when it has no limit. */
export function seatsLeftLabel(seating: DayGuestSeating): string {
	if (seating.totalCapacity === null) return '';
	const left = seating.totalCapacity - seating.booked;
	if (left > 0) return `${left} ${left === 1 ? 'place libre' : 'places libres'}`;
	return left === 0 ? 'Complet' : `Complet, ${guests(-left)} de trop`;
}

/** « 1 personne », « 4 personnes ». */
export function guests(count: number): string {
	return `${count} ${count === 1 ? 'personne' : 'personnes'}`;
}

/** The Balance still due on site, or null when nothing is (or it may not be seen). */
export function balanceDue(party: DayGuestParty): string | null {
	const due = balanceDueCents(party);
	if (due === 0 || !party.currency) return null;
	return formatCurrency(due, party.currency, 'fr-FR');
}

/** What is still owed on site, in cents. */
export function balanceDueCents(party: DayGuestParty): number {
	return (
		balanceToCollect({
			// The Day's list only holds confirmed Reservations.
			status: 'confirmed',
			isComp: party.isComp,
			balanceAmount: party.balanceAmount,
			balanceSettledAmount: party.balanceSettledAmount,
			giftCardPaidAtDoor: party.giftCardPaidAtDoor,
		}) ?? 0
	);
}

/** Whether the party has, or had, something to pay on site. */
export function hasSiteMoney(party: DayGuestParty): boolean {
	const { balanceAmount = 0, balanceSettledAmount, giftCardPaidAtDoor } = party;
	return !party.isComp && (balanceAmount > 0 || paidOnSite({ balanceSettledAmount, giftCardPaidAtDoor }) > 0);
}

/** What was already paid on site while something is still owed, or null. */
export function partlyPaid(party: DayGuestParty): string | null {
	const paid = paidOnSite({
		balanceSettledAmount: party.balanceSettledAmount,
		giftCardPaidAtDoor: party.giftCardPaidAtDoor,
	});
	if (paid === 0 || balanceDueCents(party) === 0 || !party.currency) return null;
	return formatCurrency(paid, party.currency, 'fr-FR');
}

/** When a Balance was settled, the way the door says it: « 20 h 05 ». */
export function settleTimeLabel(at: Date, timeZone?: string): string {
	const options: Intl.DateTimeFormatOptions = {
		hour: 'numeric',
		minute: '2-digit',
		hourCycle: 'h23'
	};
	if (timeZone) options.timeZone = timeZone;
	const parts = new Intl.DateTimeFormat('fr-FR', options).formatToParts(new Date(at));
	const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
	const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
	return `${Number(hour)} h ${minute}`;
}

/** A sentence to show with its hours whole: a line never ends in the middle of « 19 h 00 ». */
export const wholeHours = (text: string): string => text.replace(/(\d) h (?=\d)/g, '$1\u00a0h\u00a0');

/** What the search box matches: the name, plus phone and e-mail when they may be seen. */
export function matches(party: DayGuestParty, query: string): boolean {
	const terms = searchTerms(query);
	if (terms.length === 0) return true;
	const digits = (text: string) => text.replace(/\D/g, '');
	// Saved « +33 6 12… », a number is typed « 06 12… ».
	const number = digits(query.trim().replace(/^(\+33|0033|0)/, ''));
	return (
		searchScore(terms, [party.guestName, party.guestEmail]) > 0 ||
		(digits(query).length >= 3 && number !== '' && digits(party.guestPhone ?? '').includes(number))
	);
}

/**
 * The Seating to work on: the last one started that has not ended, otherwise the next to
 * come, and after the last one, the last one. A meal that is over leaves the screen to the next.
 */
export function currentSeatingId(seatings: DayGuestSeating[], now: Date): string | null {
	const at = now.getTime();
	const started = (s: DayGuestSeating) => new Date(s.startTime).getTime() <= at;
	const underWay = seatings.filter((s) => started(s) && at < new Date(s.endTime).getTime());
	return (underWay.at(-1) ?? seatings.find((s) => !started(s)) ?? seatings.at(-1))?.id ?? null;
}

/**
 * What the door is told of a party's meal. Its Seating is the one expected while it is under
 * way, and before that once nothing that started earlier still is: the next one to come.
 */
export function scanMeal(seatings: DayGuestSeating[], seatingId: string, timeZone: string): ScanMeal | null {
	const seating = seatings.find((s) => s.id === seatingId);
	if (!seating) return null;
	const at = (instant: string) => new Date(instant).getTime();
	const earlierEnds = seatings.filter((s) => at(s.startTime) < at(seating.startTime)).map((s) => at(s.endTime));
	return {
		service: seating.serviceKind,
		time: seatingTime(seating, timeZone),
		expectedFrom: earlierEnds.length
			? new Date(Math.min(at(seating.startTime), Math.max(...earlierEnds))).toISOString()
			: null,
		expectedUntil: seating.endTime,
	};
}

/** Asked when the sheet opens, not when the phone's copy of the Day was taken. */
export function isMealExpected(meal: ScanMeal, now: Date): boolean {
	const at = now.getTime();
	return (
		(meal.expectedFrom === null || at >= new Date(meal.expectedFrom).getTime()) &&
		at < new Date(meal.expectedUntil).getTime()
	);
}

/** Whether every Guest of the party is already in: its Ticket has nothing left to open. */
export function isAllIn(party: { quantity?: number | null; arrived?: number | null }): boolean {
	return party.quantity != null && (party.arrived ?? 0) >= party.quantity;
}

/** The refusal of a Ticket already used. The name only for who may see the guest list. */
export function usedTicketMessage(
	name: string | null | undefined,
	quantity: number | null | undefined,
	time: string | null | undefined
): string {
	// A copy of the Day taken before the hour was kept in it.
	if (!time) return 'Tout le groupe est déjà entré.';
	if (!name || !quantity) return `Billet déjà utilisé à ${time}.`;
	return `${name}, ${guests(quantity)} : déjà ${quantity === 1 ? 'entrée' : 'entrées'} à ${time}.`;
}

/** « Déjeuner », « Dîner ». */
export function serviceLabel(kind: DayGuestSeating['serviceKind']): string {
	return kind === 'lunch' ? 'Déjeuner' : 'Dîner';
}

/** « 1 couvert », « 24 couverts ». */
export function covers(count: number): string {
	return `${count} ${count === 1 ? 'couvert' : 'couverts'}`;
}

/** The total number of guests booked for a Seating (parties without quantity count as 0). */
export function seatingGuestTotal(seating: DayGuestSeating): number {
	return seating.parties.reduce((n, p) => n + (p.quantity ?? 0), 0);
}

/** Only the parties of a Seating with a non-blank Dietary Requirement. */
export function partiesWithNotes(seating: DayGuestSeating): DayGuestParty[] {
	return seating.parties.filter((p) => p.dietaryRequirements?.trim());
}

/** How many parties of the Day have Dietary Requirements: the Cuisine tab's badge. */
export function noteCount(list: DayGuestList): number {
	return list.seatings.reduce(
		(n, s) => n + s.parties.filter((p) => p.dietaryRequirements?.trim()).length,
		0
	);
}

/** The Day's Services, in order, each with its Seatings. */
export function servicesOf(
	seatings: DayGuestSeating[]
): { id: string; kind: DayGuestSeating['serviceKind']; seatings: DayGuestSeating[] }[] {
	const services: { id: string; kind: DayGuestSeating['serviceKind']; seatings: DayGuestSeating[] }[] = [];
	for (const seating of seatings) {
		let service = services.find((s) => s.id === seating.serviceId);
		if (!service) {
			service = { id: seating.serviceId, kind: seating.serviceKind, seatings: [] };
			services.push(service);
		}
		service.seatings.push(seating);
	}
	return services;
}

/** The other Seatings of the party's Service on that Day: the Move targets (issue 022). */
export function moveTargetsOf(
	seatings: DayGuestSeating[],
	party: DayGuestParty
): DayGuestSeating[] {
	const current = seatings.find((s) => party.id !== undefined && s.parties.some((p) => p.id === party.id));
	if (!current) return [];
	return seatings.filter((s) => s.serviceId === current.serviceId && s.id !== current.id);
}
