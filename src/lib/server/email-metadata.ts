/**
 * What an email of the queue knows of what it is about. `queueEmail` writes it with JSON.stringify
 * into a jsonb column: it comes back as a text.
 */
export function emailMetadata(metadata: unknown): Record<string, unknown> {
	let known = metadata;
	if (typeof known === 'string') {
		try {
			known = JSON.parse(known);
		} catch {
			return {};
		}
	}
	return known && typeof known === 'object' ? (known as Record<string, unknown>) : {};
}
