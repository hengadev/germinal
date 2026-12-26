import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callAction } from '../../src/lib/staff/call-action.ts';
import { applyAction } from './app-forms.ts';

const server = vi.fn<typeof fetch>();

describe('an action called without a form', () => {
	beforeEach(() => vi.stubGlobal('fetch', server));
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('gives back the answer of the server, for the caller to read', async () => {
		const refusal = { type: 'failure', status: 400, data: { scanRefusal: 'Billet inconnu.' } };
		server.mockResolvedValue(Response.json(refusal));

		expect(await callAction('/staff/events/e1?/scan', new URLSearchParams({ token: 't' }))).toEqual(refusal);
		expect(server).toHaveBeenCalledWith('/staff/events/e1?/scan', expect.objectContaining({ method: 'POST' }));
		expect(applyAction).not.toHaveBeenCalled();
	});

	it('tells a server that fails from one that does not answer, as the forms of SvelteKit do', async () => {
		const scan = () => callAction('/staff/events/e1?/scan', new URLSearchParams({ token: 't' }));

		server.mockResolvedValue(Response.json({ type: 'error', error: { message: 'Internal Error' } }, { status: 500 }));
		expect(await scan()).toMatchObject({ type: 'error', status: 500 });

		server.mockRejectedValue(new TypeError('Failed to fetch'));
		expect(await scan()).toEqual({ type: 'error', error: expect.anything() });

		// A proxy that cannot reach the app answers with a page of its own.
		server.mockResolvedValue(new Response('<h1>Bad Gateway</h1>', { status: 502 }));
		expect(await scan()).toEqual({ type: 'error', error: expect.anything() });
	});

	it('opens the login page once the session has ended', async () => {
		const toLogin = { type: 'redirect', status: 303, location: '/login?retour=/staff/events/e1&a-refaire=' };
		server.mockResolvedValue(Response.json(toLogin));

		await callAction('/staff/events/e1?/scan', new URLSearchParams({ token: 't' }));
		expect(applyAction).toHaveBeenCalledWith(toLogin);
	});
});
