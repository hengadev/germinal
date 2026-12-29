/**
 * The first script of `staff-offline.html` (scripts/door-page.ts): opens the door when the
 * phone holds a copy of the Day that may be read. Otherwise, or if anything fails, the page
 * stays what it is, « Pas de réseau ». Small, for the phones that hold none: the rest is only
 * read when there is one.
 */
import { openCopyWithoutServer } from '../offline/snapshot-store.ts';

openCopyWithoutServer()
	.then(async (copy) => {
		if (copy) (await import('./show.ts')).showDoor(copy);
	})
	.catch((error) => console.error(error));
