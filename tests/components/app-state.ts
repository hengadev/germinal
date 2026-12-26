/** Stands in for SvelteKit's `$app/state` in the component tests: the page that is open. */
export const page = {
	url: new URL('http://localhost/'),
	params: {} as Record<string, string>,
	route: { id: null as string | null },
	data: {} as Record<string, unknown>,
	form: null as unknown,
	status: 200,
	error: null as { message: string } | null,
};
