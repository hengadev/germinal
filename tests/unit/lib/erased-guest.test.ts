import { describe, expect, it } from 'vitest';
import { shownGuestName } from '../../../src/lib/utils/erased-guest.ts';

describe('shownGuestName', () => {
	it('says that a guest was erased, in French', () => {
		expect(shownGuestName('Anonymised')).toBe('Client effacé');
	});

	it('leaves any other name as it is', () => {
		expect(shownGuestName('Alix Garnier')).toBe('Alix Garnier');
		expect(shownGuestName(null)).toBeNull();
	});
});
