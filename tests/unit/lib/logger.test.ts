import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { logger } from '../../../src/lib/server/logger.ts';

const { error } = (logger as unknown as Record<symbol, Record<string, (value: unknown) => { message?: string }>>)[pino.symbols.serializersSym];

describe('the reason of a failure, in the log', () => {
	it('is kept when only its sentence is given, without the address in it', () => {
		expect(error('Brevo answered 400: paul@example.com is not valid')).toEqual({ message: 'Brevo answered 400: [EMAIL] is not valid' });
	});

	it('is that of an error', () => {
		expect(error(new TypeError('fetch failed'))).toMatchObject({ type: 'TypeError', message: 'fetch failed' });
	});
});
