// @vitest-environment node
/**
 * The page SvelteKit answers when it cannot draw any other (the database is out of reach).
 * Whatever it asked the server for would not come either.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../../src/error.html', import.meta.url), 'utf8');

describe('src/error.html', () => {
	it('asks for nothing: no script, no font, no image, no style from elsewhere', () => {
		expect(html).not.toMatch(/<script|<link|<img|<iframe|\ssrc=|url\(|@import|@font-face/i);
	});

	it('says it in French, then in English, with a way to try again', () => {
		const [french, english] = html.split('lang="en"');
		expect(html).toMatch(/<html lang="fr">/);
		expect(french).toContain('Un problème est survenu.');
		expect(french).toContain('<a href="">Réessayer</a>');
		expect(english).toContain('Something went wrong. Try again in a moment.');
	});

	it('shows no status, and none of the words of the failure', () => {
		expect(html).not.toContain('%sveltekit');
	});
});
