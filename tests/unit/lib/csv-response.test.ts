// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { csvResponse } from '../../../src/lib/server/csv-response';

vi.mock('../../../src/lib/server/logger', () => ({ logger: { error: vi.fn() } }));

describe('a file sent as it is read', () => {
	it('holds every piece, with a name', async () => {
		const response = await csvResponse(
			(async function* () {
				yield 'Nom';
				yield '\nÉtienne';
			})(),
			'reservations'
		);
		expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; filename="reservations-\d+\.csv"$/);
		expect(await response.text()).toBe('Nom\nÉtienne');
	});

	it('is no file at all when the first piece cannot be read', async () => {
		const chunks = (async function* (): AsyncGenerator<string> {
			throw new Error('database gone');
		})();
		await expect(csvResponse(chunks, 'reservations')).rejects.toThrow('database gone');
	});

	it('is cut short, never ended, when a later piece cannot be read', async () => {
		const response = await csvResponse(
			(async function* () {
				yield 'Nom';
				throw new Error('database gone');
			})(),
			'reservations'
		);
		await expect(response.text()).rejects.toThrow('database gone');
	});
});
