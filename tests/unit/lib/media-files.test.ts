import { describe, expect, it } from 'vitest';
import { formatRefusal, limitsHint, MO, refusalOf, typeOfContent, weightRefusal } from '../../../src/lib/utils/media-files.ts';

const limits = { photo: 10 * MO, video: 50 * MO };
const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

describe('the sentences about sizes and formats', () => {
	it('writes the limits before the choice', () => {
		expect(limitsHint(['photo', 'video'], limits)).toEqual([
			'JPEG, PNG, WebP ou GIF · 10\u00a0Mo maximum',
			'MP4, WebM ou MOV · 50\u00a0Mo maximum',
		]);
		expect(limitsHint(['photo'], { ...limits, photo: 2.5 * MO })).toEqual(['JPEG, PNG, WebP ou GIF · 2,5\u00a0Mo maximum']);
	});

	it('names the weight and the maximum', () => {
		expect(weightRefusal('video', 64 * MO, limits)).toBe('Cette vidéo est trop lourde : 64\u00a0Mo. Maximum : 50\u00a0Mo.');
		// One byte over never reads as heavy as the maximum.
		expect(weightRefusal('photo', 10 * MO + 1, limits)).toBe('Cette photo est trop lourde : 10,1\u00a0Mo. Maximum : 10\u00a0Mo.');
	});

	it('names the formats the field takes', () => {
		expect(formatRefusal(['photo'])).toBe('Ce format n’est pas accepté. Choisissez une photo JPEG, PNG, WebP ou GIF.');
		expect(formatRefusal(['video'])).toBe('Ce format n’est pas accepté. Choisissez une vidéo MP4, WebM ou MOV.');
		expect(refusalOf({ size: 1, type: 'video/mp4' }, ['photo'], limits)).toBe(formatRefusal(['photo']));
		expect(refusalOf({ size: 10 * MO, type: 'image/png' }, ['photo'], limits)).toBeNull();
	});
});

describe('what a file is, by its first bytes', () => {
	it.each([
		['\xff\xd8\xff\xe0', 'image/jpeg'],
		['\x89PNG\r\n\x1a\n', 'image/png'],
		['GIF89a', 'image/gif'],
		['RIFF0000WEBP', 'image/webp'],
		['\x1a\x45\xdf\xa3\x9f\x42\x82\x84webm', 'video/webm'],
		['\x1a\x45\xdf\xa3\x9f\x42\x82\x88matroska', null],
		['0000ftypisom', 'video/mp4'],
		['0000ftypqt  ', 'video/quicktime'],
		['0000ftypheic', null],
		['0000ftypavif', null],
		['%PDF-1.7', null],
		['<svg xmlns="', null],
		['', null],
	])('%j is %s', (head, type) => {
		expect(typeOfContent(bytes(head))).toBe(type);
	});
});
