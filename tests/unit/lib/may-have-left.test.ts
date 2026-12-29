// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { BrevoError, sendBrevoEmail } from '../../../src/lib/server/services/brevo';
import { mayHaveLeft, noteMayHaveLeft } from '../../../src/lib/server/may-have-left';

const email = { sender: { email: 'a@exemple.fr' }, to: [{ email: 'b@exemple.fr' }], subject: 's', htmlContent: 'h', textContent: 't' };
const failing = async (fetchFn: typeof fetch): Promise<BrevoError> =>
	sendBrevoEmail('key', email, fetchFn).then(
		() => expect.unreachable('it should have failed'),
		(error) => error
	);
/** As Node says it: the code is on the cause of « fetch failed ». */
const cut = (code: string) => vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code }) }));
const answer = (status: number) => vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status }));

describe('whether an email may have left although it failed', () => {
	it.each([
		['the connection refused', cut('ECONNREFUSED'), false],
		['no such host', cut('ENOTFOUND'), false],
		['the connection cut in the middle', cut('ECONNRESET'), true],
		['no answer in time', vi.fn<typeof fetch>().mockRejectedValue(new DOMException('timeout', 'TimeoutError')), true],
		['refused', answer(400), false],
		['broken', answer(500), false],
		['a gateway that gave up', answer(504), true],
	])('%s: the error and the message kept of it say the same', async (_, fetchFn, expected) => {
		const error = await failing(fetchFn);
		expect(mayHaveLeft(error)).toBe(expected);
		expect(noteMayHaveLeft(error.message)).toBe(expected);
	});

	it('does not know, for a message of another kind', () => {
		expect(noteMayHaveLeft(null)).toBe(true);
		expect(noteMayHaveLeft('Interrupted')).toBe(true);
	});
});
