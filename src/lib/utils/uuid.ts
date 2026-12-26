const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether `id` can be the id of a row. One read in an address may have been cut or mistyped:
 * Postgres answers those with an error, while the page asked for simply does not exist.
 */
export function isUuid(id: string): boolean {
	return UUID.test(id);
}
