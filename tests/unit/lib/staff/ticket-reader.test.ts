/** What reads the tickets: the browser itself, or a file of the app that has to come. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const library = vi.hoisted(() => ({
	BarcodeDetector: class {
		constructor(public options: object) {}
	},
	prepareZXingModule: vi.fn(async (_options: object) => ({})),
}));
vi.mock('barcode-detector/ponyfill', () => library);

const bytes = new Uint8Array([0, 97, 115, 109]);
const server = vi.fn<typeof fetch>();

/** Each test opens the app anew: what is loaded stays loaded. */
const openApp = async () => (await import('../../../../src/lib/staff/ticket-reader.ts')).ticketReader;
const browserReads = (formats: string[]) =>
	vi.stubGlobal(
		'BarcodeDetector',
		class Own {
			static getSupportedFormats = async () => formats;
			constructor(public options: object) {}
		}
	);

beforeEach(() => {
	vi.resetModules();
	vi.clearAllMocks();
	server.mockReset().mockImplementation(async () => new Response(bytes));
	vi.stubGlobal('fetch', server);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('ticketReader', () => {
	it('takes its file from the app, once, however many ask', async () => {
		const ticketReader = await openApp();
		const [first, second] = await Promise.all([ticketReader(), ticketReader()]);
		expect(first).toBeInstanceOf(library.BarcodeDetector);
		expect(first).toMatchObject({ options: { formats: ['qr_code'] } });
		expect(second).toBe(first);

		// The library's own address is on a CDN, which the CSP blocks.
		expect(server).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/.*zxing_reader.*\.wasm/), expect.anything());
		expect(library.prepareZXingModule).toHaveBeenCalledExactlyOnceWith({
			overrides: { wasmBinary: bytes.buffer },
			fireImmediately: true,
		});
	});

	it.each([
		['did not come', () => Promise.reject(new TypeError('Failed to fetch'))],
		['is refused', async () => new Response('', { status: 503 })],
	])('says that the file %s, and asks for it again the next time', async (_, answer) => {
		const ticketReader = await openApp();
		server.mockImplementationOnce(answer);
		await expect(ticketReader()).rejects.toThrow();
		expect(library.prepareZXingModule).not.toHaveBeenCalled();

		await expect(ticketReader()).resolves.toBeInstanceOf(library.BarcodeDetector);
		expect(server).toHaveBeenCalledTimes(2);
	});

	it('gives up a file that never comes', async () => {
		const limit = new AbortController();
		const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
		server.mockImplementation((_, options) => new Promise((_, reject) => options!.signal!.addEventListener('abort', () => reject(new Error('given up')))));
		const asked = (await openApp())();
		limit.abort();
		await expect(asked).rejects.toThrow('given up');
		expect(timeout).toHaveBeenCalledExactlyOnceWith(60_000);
	});

	it('downloads nothing where the browser reads these codes by itself', async () => {
		browserReads(['ean_13', 'qr_code']);
		const reader = await (await openApp())();
		expect(reader.constructor.name).toBe('Own');
		expect(reader).toMatchObject({ options: { formats: ['qr_code'] } });
		expect(server).not.toHaveBeenCalled();
	});

	it('takes its file where the browser reads other codes only, or none', async () => {
		browserReads([]);
		await expect((await openApp())()).resolves.toBeInstanceOf(library.BarcodeDetector);
		expect(server).toHaveBeenCalledOnce();
	});
});
