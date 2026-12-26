/**
 * What reads the code of a ticket in the image of the camera. Some browsers do it by
 * themselves. The others, on iPhone first of all, need a file of 947 KB: asked for ahead
 * (see the Staff layout), it is there when the network is not.
 */
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import readerFile from 'zxing-wasm/reader/zxing_reader.wasm?url';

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

	// Left to itself, the library takes this file from a CDN, which the CSP blocks, and never
	// asks again for one that did not come.
	const answer = await fetch(readerFile, { signal: AbortSignal.timeout(60_000) });
	if (!answer.ok) throw new Error(`The ticket reader did not come: ${answer.status}`);
	await prepareZXingModule({ overrides: { wasmBinary: await answer.arrayBuffer() }, fireImmediately: true });
	return new BarcodeDetector({ formats: ['qr_code'] });
}
