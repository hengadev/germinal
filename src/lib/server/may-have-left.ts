/** The connection was never made: nothing was handed over. */
const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Whether a message may be on its way although sending it threw. Brevo or Twilio that answers
 * « no » has not taken it. Without an answer (too long, cut in the middle, a gateway that gave
 * up) nobody knows: whoever must not write twice takes it as sent.
 */
export function mayHaveLeft(error: unknown): boolean {
	const { status } = (error ?? {}) as { status?: unknown };
	if (typeof status === 'number') return gaveUp(status);
	// `fetch` keeps the code of the connection two errors down: BrevoError, « fetch failed », the code.
	for (let one = error, deep = 0; one && deep < 5; one = (one as { cause?: unknown }).cause, deep++) {
		if (NEVER_LEFT.has(String((one as { code?: unknown }).code))) return false;
	}
	return true;
}

/** What an Admin reads then, of an email they have just sent. */
export const PERHAPS_LEFT_FR = 'Le service d’envoi n’a pas répondu : l’email est peut-être parti.';

const gaveUp = (status: number) => status === 502 || status === 504;

/** The same, of an email of the queue, where only the message of a BrevoError is kept. */
export function noteMayHaveLeft(lastError: string | null): boolean {
	const status = brevoStatus(lastError);
	if (status) return gaveUp(status);
	return !NEVER_LEFT.has(lastError?.match(/^Brevo unreachable: .*\((\w+)\)$/)?.[1] ?? '');
}

/** What Brevo answered, null when it did not. */
export const brevoStatus = (lastError: string | null): number | null =>
	Number(lastError?.match(/^Brevo answered (\d{3})\b/)?.[1]) || null;
