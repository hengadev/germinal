/**
 * What may be sent as a photo or a video, and the words that refuse it. The page asks
 * before sending and the server again on arrival, so both say the same.
 */

export type MediaKind = 'photo' | 'video';

/** The heaviest file of each kind, in bytes. The server decides (`media-limits.ts`). */
export type MediaLimits = Record<MediaKind, number>;

/** 1 Mo, as the server's settings count it. */
export const MO = 1024 * 1024;

/** For a page that was given no limits: what a server without settings accepts. */
export const DEFAULT_LIMITS: MediaLimits = { photo: 10 * MO, video: 10 * MO };

export const MEDIA_TYPES: Record<MediaKind, readonly string[]> = {
	photo: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
	video: ['video/mp4', 'video/webm', 'video/quicktime'],
};

const FORMATS: Record<MediaKind, string> = { photo: 'JPEG, PNG, WebP ou GIF', video: 'MP4, WebM ou MOV' };

/** How many of its first bytes say what a file is. */
export const HEAD_BYTES = 64;

/** The type of a file read from its first bytes, whatever its name says; null when it is
 * none of those accepted. */
export function typeOfContent(head: Uint8Array): string | null {
	const at = (start: number, text: string) =>
		[...text].every((char, i) => head[start + i] === char.charCodeAt(0));
	if (at(0, '\xff\xd8\xff')) return 'image/jpeg';
	if (at(0, '\x89PNG\r\n\x1a\n')) return 'image/png';
	if (at(0, 'GIF87a') || at(0, 'GIF89a')) return 'image/gif';
	if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
	// The same container holds the .mkv films, which browsers do not all play.
	if (at(0, '\x1a\x45\xdf\xa3')) return head.some((_, i) => at(i, 'webm')) ? 'video/webm' : null;
	if (at(4, 'ftyp')) {
		// The same container holds the iPhone's photos (HEIC) and AVIF.
		if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis'].some((brand) => at(8, brand))) return null;
		return at(8, 'qt  ') ? 'video/quicktime' : 'video/mp4';
	}
	// A QuickTime film from before « ftyp ».
	if (['moov', 'mdat', 'wide'].some((atom) => at(4, atom))) return 'video/quicktime';
	return null;
}

export const kindOfType = (type: string): MediaKind | null =>
	MEDIA_TYPES.photo.includes(type) ? 'photo' : MEDIA_TYPES.video.includes(type) ? 'video' : null;

/** With a no-break space: the figure never stands alone at the end of a line. */
const figure = (tenths: number) => `${String(tenths / 10).replace('.', ',')}\u00a0Mo`;

/** « 10 Mo maximum », for each kind a field takes. */
export function limitsHint(kinds: readonly MediaKind[], limits: MediaLimits): string[] {
	return kinds.map((kind) => `${FORMATS[kind]} · ${figure(Math.floor((limits[kind] / MO) * 10))} maximum`);
}

export function formatRefusal(kinds: readonly MediaKind[]): string {
	const choices = kinds.map((kind) => `une ${kind === 'photo' ? 'photo' : 'vidéo'} ${FORMATS[kind]}`);
	return `Ce format n’est pas accepté. Choisissez ${choices.join(', ou ')}.`;
}

/** The weight is rounded up: a file over the limit never reads as heavy as it. */
export function weightRefusal(kind: MediaKind, size: number, limits: MediaLimits): string {
	const what = kind === 'photo' ? 'Cette photo' : 'Cette vidéo';
	const weight = figure(Math.ceil((size / MO) * 10));
	return `${what} est trop lourde : ${weight}. Maximum : ${figure(Math.floor((limits[kind] / MO) * 10))}.`;
}

/**
 * Why a file cannot go to a field that takes `kinds`, or null. `type` is what its content
 * says it is (`typeOfContent`).
 */
export function refusalOf(
	{ size, type }: { size: number; type: string | null },
	kinds: readonly MediaKind[],
	limits: MediaLimits
): string | null {
	const kind = type ? kindOfType(type) : null;
	if (!kind || !kinds.includes(kind)) return formatRefusal(kinds);
	return size > limits[kind] ? weightRefusal(kind, size, limits) : null;
}
