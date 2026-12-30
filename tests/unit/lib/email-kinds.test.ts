// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { EMAIL_KINDS, emailKindFr } from '../../../src/lib/utils/email-kinds';

describe('the names of the emails', () => {
	it('has two kinds with the same name nowhere: a filter could not tell them apart', () => {
		const names = Object.values(EMAIL_KINDS);
		expect(new Set(names).size).toBe(names.length);
	});

	it('names every kind that the app sends, and no other', () => {
		const code = ['email', 'waitlist-message'].map((file) => readFileSync(`src/lib/server/services/${file}.ts`, 'utf8')).join('\n');
		const sent = new Set([...code.matchAll(/^\s*type: '([a-z_]+)',/gm)].map(([, type]) => type));
		expect([...sent].sort()).toEqual(Object.keys(EMAIL_KINDS).sort());
	});

	it('has a word for a kind of long ago', () => {
		expect(emailKindFr('toString')).toBe('Email');
		expect(emailKindFr('gift_card')).toBe('Carte cadeau');
	});
});
