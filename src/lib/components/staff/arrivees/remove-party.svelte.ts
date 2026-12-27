/**
 * The question asked before a party added on the spot is removed. Shared by the two copies of
 * the event page: the card that asks, and the sheet drawn over everything. `target` null =
 * closed.
 */
export interface RemovePartyTarget {
	reservationId: string;
	guestName: string;
	quantity: number;
}

export const removePartyForm = $state({ target: null as RemovePartyTarget | null });

export function openRemoveParty(target: RemovePartyTarget): void {
	removePartyForm.target = target;
}

export function closeRemoveParty(): void {
	removePartyForm.target = null;
}
