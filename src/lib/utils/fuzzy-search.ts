/**
 * The search of the lists of the admin. Forgiving: accents, case and
 * punctuation are ignored, the words typed may come in any order, and each
 * may be the start of a word, inside one, its letters in order (« chf »
 * finds « chef »), or one typo away. A number is never « nearly right »:
 * a word with a digit, a phone number and a booking or gift card code match
 * or not. An item matches when every word typed does; the closest matches
 * come first, the list's own order otherwise.
 */

/** How closely a typed word matches, best first. */
const EXACT_START = 3;
const INSIDE = 2;
const LOOSE = 1;

/** Lowercase, without accents, words separated by single spaces. */
export function normalizeSearch(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
		.trim();
}

/** The typed words, normalized; none for a blank query. */
export function searchTerms(query: string): string[] {
	const normalized = normalizeSearch(query);
	return normalized ? normalized.split(' ') : [];
}

/** True when `term`'s letters appear in `word` in order, starting with its first. */
function inOrder(term: string, word: string): boolean {
	if (term[0] !== word[0]) return false;
	let i = 1;
	for (let j = 1; j < word.length && i < term.length; j++) if (word[j] === term[i]) i++;
	return i === term.length;
}

/** True when `a` and `b` are at most one typo apart: a letter added,
 * dropped, changed, or two neighbours swapped. */
function oneEditApart(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1) return false;
	let i = 0;
	let j = 0;
	let edits = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			i++;
			j++;
			continue;
		}
		if (++edits > 1) return false;
		if (a.length === b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) {
			i += 2;
			j += 2;
		} else if (a.length > b.length) i++;
		else if (b.length > a.length) j++;
		else {
			i++;
			j++;
		}
	}
	return edits + (a.length - i) + (b.length - j) <= 1;
}

/** How closely one typed word matches the text's words; 0 when it doesn't. */
function termScore(term: string, text: string, words: string[], forgiving: boolean): number {
	if (words.some((word) => word.startsWith(term))) return EXACT_START;
	if (text.includes(term)) return INSIDE;
	if (!forgiving || term.length < 3) return 0;
	const loose = words.some(
		(word) =>
			inOrder(term, word) ||
			(term.length >= 4 && [term.length - 1, term.length, term.length + 1].some((n) => oneEditApart(term, word.slice(0, n))))
	);
	return loose ? LOOSE : 0;
}

function textScore(
	terms: readonly string[],
	fields: readonly (string | null | undefined)[],
	forgives: (term: string) => boolean
): number {
	const text = normalizeSearch(fields.filter(Boolean).join(' '));
	const words = text.split(' ');
	let score = EXACT_START;
	for (const term of terms) {
		score = Math.min(score, termScore(term, text, words, forgives(term)));
		if (score === 0) return 0;
	}
	return score;
}

/** How closely `fields` match the typed words: the weakest word's score,
 * 0 when one doesn't match. */
export function searchScore(terms: readonly string[], fields: readonly (string | null | undefined)[]): number {
	return textScore(terms, fields, () => true);
}

/** What an item of a list is found by. */
export interface Searchable {
	/** Names, addresses, titles: accents, order and one typo are forgiven. */
	text: readonly (string | null | undefined)[];
	/** Phone numbers, however they are written. */
	phones?: readonly (string | null | undefined)[];
	/** Booking and gift card numbers: right from their start, or not at all. */
	codes?: readonly (string | null | undefined)[];
}

/** Fewer letters and digits than this say too little to be the start of a code. */
const CODE_START = 4;

const compactCode = (text: string) => normalizeSearch(text).replaceAll(' ', '');
const compactPhone = (text: string) => text.replace(/[^\d+]/g, '');

/** How a French number is dialled: what comes after is the number itself. */
const FRENCH_PREFIX = /^(?:\+33|0033)0?|^0/;

/**
 * Whether what is typed is the number, or its start: « 06 12 » and « +336 12 » are the same
 * beginning. Digits typed without a way of dialling may also come from its middle.
 */
function isPhone(typed: string, phone: string): boolean {
	const number = compactPhone(phone);
	if (number.startsWith(typed)) return true;
	if (FRENCH_PREFIX.test(typed)) {
		return FRENCH_PREFIX.test(number) && number.replace(FRENCH_PREFIX, '').startsWith(typed.replace(FRENCH_PREFIX, ''));
	}
	return !typed.startsWith('+') && typed.length >= 3 && number.includes(typed);
}

/** The `items` matching `query`, closest first, in their order otherwise;
 * all of them for a blank query. */
export function fuzzyFilter<T>(
	items: readonly T[],
	query: string,
	fields: (item: T) => Searchable | readonly (string | null | undefined)[]
): T[] {
	const terms = searchTerms(query);
	if (terms.length === 0) return [...items];
	const forgives = (term: string) => !/\d/.test(term);
	const code = compactCode(query);
	const phone = /^[\s\d+().-]*\d[\s\d+().-]*$/.test(query) ? compactPhone(query) : '';

	const scoreOf = (item: T): number => {
		const found = fields(item);
		const { text, phones = [], codes = [] }: Searchable = 'text' in found ? found : { text: found };
		const numbered =
			(phone !== '' && phones.some((p) => p && isPhone(phone, p))) ||
			(code.length >= CODE_START && codes.some((c) => c && compactCode(c).startsWith(code)));
		return numbered ? EXACT_START : textScore(terms, text, forgives);
	};

	return items
		.map((item) => ({ item, score: scoreOf(item) }))
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score)
		.map(({ item }) => item);
}
