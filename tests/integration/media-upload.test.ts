// @vitest-environment node
//
// The limits of photos and videos, by kind, and files judged by their content.
// Real test database; the storage is stood in for.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { media, siteSettings } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();
const MO = 1024 * 1024;

const env = vi.hoisted(() => ({
	DATABASE_URL: '',
	USE_MOCK_DATA: false,
	MAX_FILE_SIZE: 0,
	ALLOWED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
	ALLOWED_VIDEO_TYPES: ['video/mp4', 'video/webm', 'video/quicktime'],
}));
const stored = vi.hoisted(() => vi.fn(async (key: string) => ({ url: `https://media.test/${key}`, key })));

vi.mock('../../src/lib/server/env', () => ({ env, isDevelopment: () => true }));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));
vi.mock('../../src/lib/server/services/s3', () => ({ uploadStreamToS3: stored, deleteFromS3: vi.fn() }));

const { POST } = await import('../../src/routes/api/media/upload/+server');
const { mediaLimits } = await import('../../src/lib/server/media-limits');
const { setHeroMedia } = await import('../../src/lib/server/services/site-settings');

const JPEG = '\xff\xd8\xff\xe0';
const MP4 = '\0\0\0\x18ftypisom';

function fileOf(head: string, size: number, name: string, type: string): File {
	const bytes = new Uint8Array(size);
	bytes.set(Uint8Array.from(head, (char) => char.charCodeAt(0)));
	return new File([bytes], name, { type });
}

async function send(file: File, entityType: 'talent' | 'event' = 'event', uploadId = randomUUID()) {
	const body = new FormData();
	body.append('file', file);
	body.append('entityType', entityType);
	body.append('uploadId', uploadId);
	const request = new Request('http://admin.test/api/media/upload', { method: 'POST', body });
	try {
		const answer = await POST({ request, locals: { user: { id: 'a', role: 'admin' } } } as never);
		return { status: answer.status, ...((await answer.json()) as { media: { id: string; s3Key: string; mimeType: string }[] }) };
	} catch (err) {
		const { status, body: said } = err as { status: number; body: { message: string } };
		return { status, message: said.message, media: [] };
	}
}

beforeEach(async () => {
	await setupTestDatabase();
	stored.mockClear();
	env.DATABASE_URL = TEST_DATABASE_URL;
	env.MAX_FILE_SIZE = 50 * MO;
	delete process.env.BODY_SIZE_LIMIT;
});
afterAll(async () => {
	await closeTestDatabase();
});

describe('the limits, by kind of file', () => {
	it('keeps 10 Mo for a photo and 50 Mo for a video', async () => {
		expect(mediaLimits()).toEqual({ photo: 10 * MO, video: 50 * MO });
		expect(await send(fileOf(JPEG, 12 * MO, 'a.jpg', 'image/jpeg'))).toMatchObject({
			status: 400,
			message: 'Cette photo est trop lourde : 12\u00a0Mo. Maximum : 10\u00a0Mo.',
		});
		expect((await send(fileOf(MP4, 12 * MO, 'a.mp4', 'video/mp4'))).status).toBe(201);
		expect(await send(fileOf(MP4, 51 * MO, 'b.mp4', 'video/mp4'))).toMatchObject({
			message: 'Cette vidéo est trop lourde : 51\u00a0Mo. Maximum : 50\u00a0Mo.',
		});
	});

	it('refuses what it refused before when the settings are not changed', async () => {
		env.MAX_FILE_SIZE = 10 * MO;
		expect(mediaLimits()).toEqual({ photo: 10 * MO, video: 10 * MO });
		expect(await send(fileOf(MP4, 12 * MO, 'a.mp4', 'video/mp4'))).toMatchObject({
			message: 'Cette vidéo est trop lourde : 12\u00a0Mo. Maximum : 10\u00a0Mo.',
		});
	});

	it('promises no more than the whole request may hold', () => {
		process.env.BODY_SIZE_LIMIT = '15M';
		expect(mediaLimits()).toEqual({ photo: 10 * MO, video: 14 * MO });
		process.env.BODY_SIZE_LIMIT = '55M';
		expect(mediaLimits()).toEqual({ photo: 10 * MO, video: 50 * MO });
		process.env.BODY_SIZE_LIMIT = 'Infinity';
		expect(mediaLimits().video).toBe(50 * MO);
	});
});

describe('a file whose name lies about its format', () => {
	it.each([
		['a PDF named photo.jpg', '%PDF-1.7'],
		['an SVG named photo.jpg', '<svg xmlns="http://www.w3.org/2000/svg">'],
		['an iPhone photo named photo.jpg', '\0\0\0\x18ftypheic'],
	])('refuses %s, in French', async (_, head) => {
		expect(await send(fileOf(head, 100, 'photo.jpg', 'image/jpeg'), 'talent')).toMatchObject({
			status: 400,
			message: 'Ce format n’est pas accepté. Choisissez une photo JPEG, PNG, WebP ou GIF.',
		});
		expect(stored).not.toHaveBeenCalled();
	});

	it('stores a photo under what it really is, and refuses a video for a Talent', async () => {
		const answer = await send(fileOf(JPEG, 100, 'a.png', 'image/png'), 'talent');
		expect(answer.media[0]).toMatchObject({ mimeType: 'image/jpeg', s3Key: expect.stringMatching(/\.jpg$/) });
		expect((await send(fileOf(MP4, 100, 'a.jpg', 'image/jpeg'), 'talent')).status).toBe(400);
	});
});

describe('the same file sent twice', () => {
	it('gives one photo, one after the other or at once', async () => {
		const id = randomUUID();
		const file = fileOf(JPEG, 100, 'a.jpg', 'image/jpeg');
		const [first, second] = await Promise.all([send(file, 'talent', id), send(file, 'talent', id)]);
		const third = await send(file, 'talent', id);
		expect([second.media[0].id, third.media[0].id]).toEqual([first.media[0].id, first.media[0].id]);
		expect(await testDb.select().from(media)).toHaveLength(1);
		expect(stored).toHaveBeenCalledOnce();
	});
});

describe('the home page’s photo and video', () => {
	async function sendToSite(file: File, role: 'hero_image' | 'hero_video') {
		const body = new FormData();
		body.append('file', file);
		body.append('entityType', 'site');
		body.append('role', role);
		body.append('uploadId', randomUUID());
		const request = new Request('http://admin.test/api/media/upload', { method: 'POST', body });
		try {
			const answer = await POST({ request, locals: { user: { id: 'a', role: 'admin' } } } as never);
			return ((await answer.json()) as { media: { id: string }[] }).media[0].id;
		} catch (err) {
			return (err as { body: { message: string } }).body.message;
		}
	}
	const rows = () => testDb.select().from(media);

	it('takes each by its own limit, and belongs to nothing until it is kept', async () => {
		expect(await sendToSite(fileOf(MP4, MO, 'a.mp4', 'video/mp4'), 'hero_image')).toContain('Ce format n’est pas accepté');
		expect(await sendToSite(fileOf(JPEG, 100, 'a.jpg', 'image/jpeg'), 'hero_video')).toContain('Ce format n’est pas accepté');
		await sendToSite(fileOf(MP4, 12 * MO, 'a.mp4', 'video/mp4'), 'hero_video');
		expect(await rows()).toMatchObject([{ siteRole: null, eventId: null, talentId: null, role: null }]);
	});

	it('removes the former file once the new one is saved, and may be asked twice', async () => {
		const first = await sendToSite(fileOf(JPEG, 100, 'a.jpg', 'image/jpeg'), 'hero_image');
		const second = await sendToSite(fileOf(JPEG, 100, 'b.jpg', 'image/jpeg'), 'hero_image');
		expect(await setHeroMedia('hero_image', first)).toEqual({ changed: true });
		expect(await setHeroMedia('hero_video', first)).toBeNull();
		expect(await setHeroMedia('hero_image', second)).toEqual({ changed: true });
		expect(await setHeroMedia('hero_image', second)).toEqual({ changed: false });
		expect(await setHeroMedia('hero_image', first)).toBeNull();
		expect((await rows()).map((row) => [row.id, row.siteRole])).toEqual([[second, 'hero_image']]);
		expect((await testDb.select().from(siteSettings))[0].heroImageId).toBe(second);
	});
});
