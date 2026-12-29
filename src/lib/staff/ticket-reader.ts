/**
 * What reads the code of a ticket in the image of the camera. Some browsers do it by
 * themselves. The others, on iPhone first of all, need a file of 947 KB: asked for ahead
 * (see the Staff layout), it is there when the network is not. The page keeps it itself: the
 * service worker would have every phone download it, those of the public site included.
 */
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import readerFile from 'zxing-wasm/reader/zxing_reader.wasm?url';

const CACHE = 'ticket-reader';

let reader: Promise<BarcodeDetector> | null = null;

/** The reader, loaded once. Rejected when its file does not come: it can then be asked for again. */
export function ticketReader(): Promise<BarcodeDetector> {
	reader ??= load().catch((error) => {
		reader = null;
		throw error;
	});
	return reader;
}

async function load(): Promise<BarcodeDetector> {
	const { BarcodeDetector: Own } = globalThis as { BarcodeDetector?: typeof BarcodeDetector };
	if (Own && (await Own.getSupportedFormats()).includes('qr_code')) return new Own({ formats: ['qr_code'] });

	const kept = await globalThis.caches?.open(CACHE).catch(() => undefined);
	const file = await (await kept?.match(readerFile).catch(() => undefined))?.arrayBuffer();
	await prepareZXingModule({ overrides: { wasmBinary: file ?? (await download(kept)) }, fireImmediately: true });
	return new BarcodeDetector({ formats: ['qr_code'] });
}

async function download(kept: Cache | undefined): Promise<ArrayBuffer> {
	// Left to itself, the library takes this file from a CDN, which the CSP blocks, and never
	// asks again for one that did not come.
	const answer = await fetch(readerFile, { signal: AbortSignal.timeout(60_000) });
	if (!answer.ok) throw new Error(`The ticket reader did not come: ${answer.status}`);
	const file = await answer.arrayBuffer();
	if (kept) {
		// The one of an earlier version makes room. On a full phone, the camera reads all the same.
		await kept
			.keys()
			.then((earlier) => Promise.all(earlier.map((request) => kept.delete(request))))
			.then(() => kept.put(readerFile, new Response(file)))
			.catch(() => {});
	}
	return file;
}
