/** A list that the server gives, or null when it could not be read: that is not an empty one. */
export const readList = <T>(url: string): Promise<T | null> =>
	fetch(url)
		.then((answer): Promise<T> | null => (answer.ok ? answer.json() : null))
		.catch(() => null);

export const STAFF_NOT_LOADED = 'Le staff n’a pas pu être chargé.';
export const ROLES_NOT_LOADED = 'Les rôles n’ont pas pu être chargés.';
