/** `$app/state` for a test that changes page under a layout: what reads it is told. */
export { navigating } from './app-navigating.svelte.ts';

let url = $state.raw(new URL('http://localhost/admin'));

export const page = {
	get url() {
		return url;
	},
	set url(next: URL) {
		url = next;
	},
	params: {} as Record<string, string>,
	route: { id: null as string | null },
	data: {} as Record<string, unknown>,
	form: null as unknown,
	status: 200,
	error: null as { message: string } | null,
};
