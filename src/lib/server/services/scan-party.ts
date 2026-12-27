import { balanceDue, scanMeal, settleTimeLabel } from '#lib/components/staff/arrivees/helpers.ts';
import type { DayGuestParty, DayGuestSeating } from './day-guest-list';

/**
 * The scan result party, shaped once for the wire: only what the Scanner
 * shows — no Date, no contact details. Shared by the scan action (issue
 * 018) and the offline Day snapshot (issue 060).
 */
export function scanParty(
	party: DayGuestParty,
	door: { timeZone: string; seatings: DayGuestSeating[]; seatingId: string }
) {
	return {
		id: party.id ?? null,
		guestName: party.guestName ?? null,
		quantity: party.quantity ?? null,
		arrived: party.arrived ?? 0,
		// The words of the party's card, so the scan and the list agree.
		balance: balanceDue(party),
		isComp: party.isComp ?? false,
		dietaryRequirements: party.dietaryRequirements ?? null,
		dietaryDeclared: party.dietaryDeclared ?? false,
		enteredAt: party.lastCheckInAt ? settleTimeLabel(party.lastCheckInAt, door.timeZone) : null,
		meal: scanMeal(door.seatings, door.seatingId, door.timeZone),
	};
}

export type ScanPartyWire = ReturnType<typeof scanParty>;
