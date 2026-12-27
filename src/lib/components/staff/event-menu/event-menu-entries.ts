/**
 * What the ⋮ beside an Event's title offers. The ⋮ of the header reads it too, so that no
 * entry is in both.
 */
export interface EventPageData {
	access?: { day: string | null; canWalkIn: boolean; canComp: boolean; canCloseBookings: boolean };
	arrivees?: unknown;
}

export function eventMenuEntries({ access, arrivees }: EventPageData) {
	// The walk-in and the invitation go on the guest list of a Day under way.
	const duringDay = Boolean(access?.day && arrivees);
	return {
		walkIn: duringDay && Boolean(access?.canWalkIn),
		comp: duringDay && Boolean(access?.canComp),
		closeBookings: Boolean(access?.canCloseBookings)
	};
}
