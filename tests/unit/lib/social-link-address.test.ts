import { describe, expect, it } from 'vitest';
import { normalizeSocialLink } from '#lib/utils/social-links.ts';

describe('normalizeSocialLink', () => {
	it('turns a handle into the profile address of its network', () => {
		expect(normalizeSocialLink('instagram', '@camille')).toBe('https://instagram.com/camille');
		expect(normalizeSocialLink('twitter', '@camille')).toBe('https://twitter.com/camille');
	});

	it('gives a bare address the https scheme', () => {
		expect(normalizeSocialLink('instagram', 'instagram.com/camille')).toBe(
			'https://instagram.com/camille'
		);
	});

	it('keeps a full https address as it is, trimmed', () => {
		expect(normalizeSocialLink('linkedin', '  https://linkedin.com/in/camille ')).toBe(
			'https://linkedin.com/in/camille'
		);
	});

	it('refuses a javascript: or any other scheme, so the schema refuses it too', () => {
		expect(normalizeSocialLink('website', 'javascript:alert(1)')).toBe('javascript:alert(1)');
		expect(normalizeSocialLink('instagram', 'camille')).toBe('camille');
		expect(normalizeSocialLink('website', 'data:text/html,hi')).toBe('data:text/html,hi');
		expect(normalizeSocialLink('website', 'HTTPS://ok.example')).toBe('HTTPS://ok.example');
	});

	it('leaves an empty field empty', () => {
		expect(normalizeSocialLink('instagram', '   ')).toBe('');
	});

	it('refuses a handle on a network with no profile page', () => {
		expect(normalizeSocialLink('website', '@camille')).toBe('@camille');
	});

	it('refuses a path that is not an address', () => {
		expect(normalizeSocialLink('website', '/relative/path')).toBe('/relative/path');
		expect(normalizeSocialLink('website', 'my site.com')).toBe('my site.com');
	});
});
