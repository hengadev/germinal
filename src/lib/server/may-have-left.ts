/** The connection was never made: nothing was handed over. */
const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Whether a message may be on its way although sending it threw. Brevo or Twilio that answers
 * « no » has not taken it. Without an answer (too long, cut in the middle, a gateway that gave
 * up) nobody knows: whoever must not write twice takes it as sent.
 */
export function mayHaveLeft(error: unknown): boolean {
	const { status, code, cause } = (error ?? {}) as { status?: unknown; code?: unknown; cause?: { code?: unknown } };
	if (typeof status === 'number') return status === 502 || status === 504;
	return !NEVER_LEFT.has(String(cause?.code ?? code));
}
