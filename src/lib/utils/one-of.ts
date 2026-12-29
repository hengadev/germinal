/**
 * A value of the address, which people write and bookmarks keep, among the choices of its menu:
 * `''`, the whole list, when it is none of them. Apart from list-address, for the server too.
 */
export function oneOf<const T extends string>(value: string | null, choices: readonly T[]): T | '' {
	return choices.find((choice) => choice === value) ?? '';
}
