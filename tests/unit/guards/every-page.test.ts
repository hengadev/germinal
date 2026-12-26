// @vitest-environment node
/**
 * Every page of the Admin and Staff apps checks by itself who asks for its data, and who
 * sends its forms. The check of its layouts is not enough: SvelteKit can be asked for the
 * data of a page alone, and never runs a layout before a form.
 *
 * The pages are read from the folders, so a new one is covered as soon as it exists.
 */
import { isActionFailure, isHttpError, isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

// Whatever a page reads before it has refused is read for a stranger too.
vi.mock('#lib/server/db/index.ts', () => ({
	db: new Proxy({}, { get: (_, method) => { throw new Error(`reads the database (${String(method)}) before it refuses`); } }),
}));

type Handler = (event: never) => unknown;
type Page = { load?: Handler; actions?: Record<string, Handler> };

const files = import.meta.glob<Page>('../../../src/routes/**/+page.server.ts');

/** The pages of an app, by address. The one that answers every wrong address has no data to refuse. */
const pagesOf = (app: '(admin)' | '(staff)') =>
	Object.entries(files)
		.map(([file, open]) => ({ address: file.split(`/${app}`)[1]?.replace('/+page.server.ts', ''), open }))
		.filter(({ address }) => address && !address.endsWith('[...path]'));

const STAFF_MEMBER = { id: 'u1', email: 'a@a.com', role: 'staff', createdAt: new Date() };

/** What someone gets: the status of a refusal, the address they are sent to, or the answer. */
async function outcome(handler: Handler, address: string, user: typeof STAFF_MEMBER | null) {
	const url = new URL(address, 'http://localhost');
	const params = { id: '00000000-0000-4000-8000-000000000000', key: 'a@a.com' };
	const event = {
		url,
		params,
		locals: { user, isAdminDomain: true, isStaffDomain: true },
		request: new Request(url, { method: 'POST', body: new FormData() }),
		cookies: { get: () => undefined, set: () => {}, delete: () => {} },
		depends: () => {},
		getClientAddress: () => '198.51.100.9',
	};
	try {
		const answer = await handler(event as never);
		return isActionFailure(answer) ? answer.status : answer;
	} catch (thrown) {
		if (isHttpError(thrown)) return thrown.status;
		if (isRedirect(thrown)) return thrown.location;
		throw thrown;
	}
}

describe('the data of a page of the Admin app', () => {
	it.each(pagesOf('(admin)'))('is refused to a stranger and to a staff member: $address', async ({ address, open }) => {
		const { load } = await open();
		expect(await outcome(load!, address!, null)).toBe(401);
		expect(await outcome(load!, address!, STAFF_MEMBER)).toBe(403);
	});
});

describe('the data of a page of the Staff app', () => {
	it.each(pagesOf('(staff)'))('leads a stranger to the login page: $address', async ({ address, open }) => {
		const { load } = await open();
		expect(await outcome(load!, address!, null)).toMatch(/^\/login/);
	});
});

const formsOf = async (app: '(admin)' | '(staff)') => {
	const pages = await Promise.all(pagesOf(app).map(async ({ address, open }) => ({ address: address!, actions: (await open()).actions })));
	return pages.flatMap(({ address, actions = {} }) =>
		Object.entries(actions).map(([name, send]) => ({ address, form: `${address}?/${name}`, send })),
	);
};

describe('a form of the Admin app', async () => {
	it.each(await formsOf('(admin)'))('records nothing for a stranger, nor for a staff member: $form', async ({ address, send }) => {
		// Changing one's own password is for whoever is signed in.
		const ownPassword = address === '/admin/change-password';
		expect(await outcome(send, address, null)).toSatisfy((answer) => answer === 401 || (ownPassword && /^\/login/.test(String(answer))));
		if (!ownPassword) expect(await outcome(send, address, STAFF_MEMBER)).toBe(403);
	});
});

describe('a form of the Staff app', async () => {
	it.each(await formsOf('(staff)'))('records nothing for a stranger: $form', async ({ address, send }) => {
		expect(await outcome(send, address, null)).toSatisfy((answer) => answer === 401 || /^\/login/.test(String(answer)));
	});
});
