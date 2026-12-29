/**
 * Phone numbers, as people write them and as a text message needs them. With
 * no country code a number is French: « 06 12 34 56 78 », « 06.12.34.56.78 ».
 * From elsewhere it starts with « + » or « 00 ». It is stored as typed, and
 * turned into « +33612345678 » when a text leaves.
 */

/** A French mobile, as people write it. */
export const PHONE_EXAMPLE = '06 12 34 56 78';

/** « +33612345678 », or null when this cannot be one phone number. */
export function internationalPhone(typed: string): string | null {
	// Letters: this is more than a number. 50 characters are all the database keeps.
	if (typed.length > 50 || /\p{L}/u.test(typed)) return null;

	const number = typed
		// « +44 (0)7700… »: this 0 is only dialled inside the country.
		.replace(/^([^\d+]*(?:\+|00)[\d\s.-]*)\(0\)/, '$1')
		// Spaces, dots and dashes only help to read.
		.replace(/[^\d+]/g, '')
		.replace(/^00/, '+')
		.replace(/^0/, '+33')
		// « +33 06… », often written with both.
		.replace(/^\+330/, '+33');
	return (number.startsWith('+33') ? /^\+33[1-9]\d{8}$/ : /^\+[1-9]\d{7,14}$/).test(number) ? number : null;
}

/**
 * The number a text message leaves for, or null when it would reach nobody: a
 * French landline rings, but receives none. Abroad, nothing tells them apart.
 */
export function textablePhone(typed: string): string | null {
	const phone = internationalPhone(typed);
	return phone && !/^\+33[^67]/.test(phone) ? phone : null;
}

/** A number is not cut at the end of a line. */
const whole = (phone: string) => phone.replaceAll(' ', '\u00a0');

/** « +33 6 12 34 56 78 », to read a number back. The groups of the other countries differ: left whole. */
export function readablePhone(phone: string): string {
	return whole(phone.replace(/^\+33(\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '+33 $1 $2 $3 $4 $5'));
}

/** A number as it is said aloud in France: « 06 12 34 56 78 »; from elsewhere, with its code. */
export function spokenPhone(typed: string): string {
	const phone = internationalPhone(typed);
	if (!phone?.startsWith('+33')) return readablePhone(phone ?? typed);
	return whole(phone.replace(/^\+33(\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '0$1 $2 $3 $4 $5'));
}

/** What a tap on the number dials: without the spaces that help to read, nor the 0 of « +44 (0)7700… ». */
export function phoneLink(phone: string): string {
	return `tel:${internationalPhone(phone) ?? phone.replace(/[^\d+]/g, '')}`;
}

/**
 * Why a typed number is refused, in French. Undefined when it works, or when
 * none is given and none is needed. Two rows of the narrowest form, no more.
 */
export function phoneProblem(typed: string, forTexts = false): string | undefined {
	if (!typed.trim()) return forTexts ? 'Il faut un numéro de mobile pour envoyer un SMS.' : undefined;
	if (!internationalPhone(typed)) return `Numéro non valide. Exemples : ${whole(PHONE_EXAMPLE)}, ${whole('+44 7700 900123')}`;
	if (forTexts && !textablePhone(typed)) return 'Un fixe ne reçoit pas de SMS : il faut un mobile.';
}
