// @vitest-environment node
/**
 * What a phone has without a network, read in the production build: the page that the service
 * worker answers on each of the three sites, and all the files that the door asks for. One that
 * is missing would leave the page on « Pas de réseau » at the door.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { appAt } from '../../src/lib/page-error.ts';
import { CLIENT, noBuild } from '../fixtures/production-build.ts';

type Handler = (event: object) => void;

/** A browser that has installed the service worker of the build, and lost the network. */
async function withoutNetwork() {
	const handlers: Record<string, Handler[]> = {};
	const kept = new Map<string, Response>();
	const cache = {
		match: async (request: Request | string) => kept.get(typeof request === 'string' ? request : request.url)?.clone(),
		put: async (request: Request | string, response: Response) =>
			void kept.set(typeof request === 'string' ? request : request.url, response),
		keys: async () => [...kept.keys()].map((url) => new Request(url)),
		delete: async (request: Request) => kept.delete(request.url)
	};
	let network = true;
	const start = (origin: string) => {
		const location = new URL('/sw.js', origin);
		// As a browser does, an address without a host is one of the site.
		class SiteRequest extends Request {
			constructor(input: string | URL | Request, init?: RequestInit) {
				super(input instanceof Request ? input : new URL(input, origin), init);
			}
		}
		const scope: Record<string, unknown> = {
			location, URL, Response, Headers, Request: SiteRequest, AbortController, setTimeout, clearTimeout, console,
			registration: { scope: `${origin}/` },
			skipWaiting: async () => {},
			clients: { claim: async () => {} },
			addEventListener: (type: string, handler: Handler) => (handlers[type] ??= []).push(handler),
			caches: {
				open: async () => cache,
				keys: async () => [],
				match: async (name: string) => {
					const url = new URL(name, origin).href;
					return [...kept].find(([key]) => key.split('?')[0] === url)?.[1].clone();
				}
			},
			fetch: async (request: Request) => {
				if (!network) throw new TypeError('Failed to fetch');
				return new Response(new URL(request.url).pathname);
			},
			ExtendableEvent: class {}, FetchEvent: class {}
		};
		scope.self = scope;
		vm.createContext(scope);
		const run = (file: string) => vm.runInContext(readFileSync(path.join(CLIENT, file), 'utf8'), scope);
		scope.importScripts = run;
		run('sw.js');
	};
	const tell = async (type: string, event: object) => {
		const work: Promise<unknown>[] = [];
		for (const handler of handlers[type] ?? []) handler({ type, waitUntil: (done: Promise<unknown>) => work.push(done), ...event });
		await Promise.all(work);
	};
	return {
		kept,
		async open(href: string) {
			start(new URL(href).origin);
			await tell('install', {});
			await tell('activate', {});
			network = false;
			let answer: Promise<Response> | undefined;
			const request = new Request(href);
			Object.defineProperty(request, 'mode', { value: 'navigate' });
			await tell('fetch', { request, respondWith: (response: Promise<Response>) => (answer = response) });
			return (await answer!).text();
		}
	};
}

describe.skipIf(noBuild)('without a network, once the app is built', () => {
	it.each([
		['https://staff.germinalstudio.co/staff'],
		['https://staff.germinalstudio.co/staff/events/e1?onglet=arrivees'],
		['https://staff-staging.germinalstudio.co/staff/taches'],
		['http://localhost:3001/staff/events/e1'],
		['https://germinal.henga.dev/staff'],
		['https://germinalstudio.co/'],
		['https://germinalstudio.co/staff'],
		['https://staging.germinalstudio.co/events/table-d-hiver'],
		['https://admin.germinalstudio.co/admin/events'],
		['https://admin-staging.germinalstudio.co/admin'],
		['http://localhost:3001/staffing'],
		['http://localhost:3001/admin']
	])('%s', async (href) => {
		const answer = await (await withoutNetwork()).open(href);
		expect(answer).toBe(appAt(new URL(href)) === 'staff' ? '/staff-offline' : '/offline');
	});

	it('keeps every file that the door asks for, and not the reader of codes', async () => {
		const browser = await withoutNetwork();
		await browser.open('https://staff.germinalstudio.co/staff');
		const kept = new Set([...browser.kept.keys()].map((url) => new URL(url).pathname));

		const asked = new Set<string>();
		const read = (file: string) => {
			if (asked.has(file)) return;
			asked.add(file);
			if (!/\.(js|css|html)$/.test(file)) return;
			const text = readFileSync(CLIENT + file, 'utf8');
			const names =
				file.endsWith('.html')
					? [...text.matchAll(/<script type="module" src="([^"]+)"/g)]
					: file.endsWith('.css')
						? [...text.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
						: [...text.matchAll(/["'`](\.\.?\/[\w./-]+\.(?:js|css|woff2?|wasm))["'`]/g)];
			for (const [, name] of names) if (!name.startsWith('data:')) read(path.posix.resolve(path.posix.dirname(file), name));
		};
		read('/staff-offline.html');
		asked.delete('/staff-offline.html');

		// The parts of the page were found: scripts, style, fonts.
		for (const kind of [/\.js$/, /\.css$/, /inter.*\.woff2$/]) expect([...asked].some((file) => kind.test(file))).toBe(true);
		const missing = [...asked].filter((file) => !kept.has(file));
		// Kept apart by the page, on the phones that need it (src/lib/staff/ticket-reader.ts).
		expect(missing).toEqual([expect.stringMatching(/zxing_reader.*\.wasm$/)]);
	});
});
