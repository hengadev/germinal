/** What the erasure of a guest leaves where their name was. */
export const ANONYMISED_NAME = 'Anonymised';
export const ERASED = 'Client effacé';

/** The name of a guest as a page shows it. */
export const shownGuestName = <Name extends string | null>(name: Name) => (name === ANONYMISED_NAME ? ERASED : name);
