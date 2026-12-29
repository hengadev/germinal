/**
 * What the login says past its limit: written by the server with its answer, and again by the
 * page as the minutes go by.
 */
export function tooManyAttempts(seconds: number): string {
	const minutes = Math.max(1, Math.ceil(seconds / 60));
	return `Trop de tentatives. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`;
}
