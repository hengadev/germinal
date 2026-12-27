/** The meal a party is booked for, told to the door. */
export interface ScanMeal {
	service: 'lunch' | 'dinner';
	/** Its hour on the Event's clock: « 19 h 00 ». */
	time: string;
	/** The instants between which these Guests are the ones expected; null: any time before. */
	expectedFrom: string | null;
	expectedUntil: string;
}

/** The scan result party, shaped by the `scan` action for the wire. */
export interface ScanParty {
	id: string | null;
	guestName: string | null;
	quantity: number | null;
	arrived: number;
	/** Balance due at the venue, already formatted, or null. */
	balance: string | null;
	isComp: boolean;
	/** Never in the phone's copy of the Day: health data does not stay on a phone. */
	dietaryRequirements?: string | null;
	/** Something was declared that this person may not read, or not here. */
	dietaryDeclared?: boolean;
	/** The two below are missing from a copy of the Day taken before they were kept in it. */
	/** When the last Guests came in, « 12 h 21 », or null when none has. */
	enteredAt?: string | null;
	meal?: ScanMeal | null;
}
