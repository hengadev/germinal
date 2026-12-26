/**
 * Reading the page on screen again, for someone who asked for nothing: the hour of an
 * update, or coming back to the page. When the data of a page does not come, SvelteKit puts
 * an error page in its place. A weak network must not cost what is on screen.
 */
import { refreshAll } from '$app/navigation';

/** The readings under way: each one is told when its data does not come. */
const readings = new Set<() => void>();
let guarded: typeof fetch | null = null;

/**
 * SvelteKit asks for the data of a page through `window.fetch`, so that others can step in:
 * while the page on screen is read again, either its data comes whole, or the request stays
 * without an answer and nothing on screen changes.
 */
function guardData() {
	if (window.fetch === guarded) return;
	const { fetch } = window;
	window.fetch = guarded = async (...request) => {
		const { pathname } = new URL(request[0] instanceof Request ? request[0].url : request[0], location.href);
		if (readings.size === 0 || pathname !== `${location.pathname}/__data.json`) return fetch(...request);
		const answer = await fetch(...request)
			.then(async (answer) => answer.status < 500 && new Response(await answer.arrayBuffer(), answer))
			.catch(() => false as const);
		if (answer) return answer;
		for (const lost of readings) lost();
		return new Promise<never>(() => {});
	};
}

/** Reads the page on screen again. False when its data does not come: what is there stays. */
export async function readPage(): Promise<boolean> {
	guardData();
	let lost!: () => void;
	const cut = new Promise<boolean>((resolve) => (lost = () => resolve(false)));
	readings.add(lost);
	try {
		return await Promise.race([refreshAll().then(() => true), cut]);
	} finally {
		readings.delete(lost);
	}
}
