/**
 * The heaviest photo and video the server takes, decided here alone and given to the pages.
 */
import { env } from '#lib/server/env.ts';
import { MO, type MediaLimits } from '#lib/utils/media-files.ts';

/** What each kind may weigh at most, whatever the settings allow. */
const CEILINGS: MediaLimits = { photo: 10 * MO, video: 50 * MO };

/** What a request holds besides its file: taken off the adapter's limit, one whole Mo. */
const AROUND_THE_FILE = MO;

/** `BODY_SIZE_LIMIT` as the adapter reads it: bytes, or with K, M or G. */
function bodyLimit(value: string | undefined): number {
	const match = /^\s*(\d+(?:\.\d+)?)\s*([KMG])?\s*$/i.exec(value ?? '');
	if (!match) return Infinity;
	const unit = { K: 1024, M: MO, G: 1024 * MO }[match[2]?.toUpperCase() as 'K' | 'M' | 'G'] ?? 1;
	return Number(match[1]) * unit;
}

/**
 * `MAX_FILE_SIZE` still bounds every file. So does the adapter's `BODY_SIZE_LIMIT`, which
 * counts the whole request: the page then never promises what would be cut off.
 */
export function mediaLimits(): MediaLimits {
	const room = Math.max(bodyLimit(process.env.BODY_SIZE_LIMIT) - AROUND_THE_FILE, 0);
	const bounded = (kind: keyof MediaLimits) => Math.min(CEILINGS[kind], env.MAX_FILE_SIZE, room);
	return { photo: bounded('photo'), video: bounded('video') };
}
