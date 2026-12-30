import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Every address under /admin that no page answers. Without this one, SvelteKit shows the
// error page of the root, which has no menu.
export const load: PageServerLoad = () => error(404, 'Cette page n’existe pas. Vérifiez l’adresse.');
