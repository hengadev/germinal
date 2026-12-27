import { describe, expect, it } from 'vitest';
import { guestChannels, guestReach, refundNoticeFr } from '../../../src/lib/utils/guest-notice';

const guest = { guestEmail: null, guestPhone: null, notificationPreference: 'both' };

describe('who hears of a cancellation or a refund', () => {
	it.each([
		['an address', { guestEmail: 'a@example.com' }, 'email'],
		['an address and a mobile', { guestEmail: 'a@example.com', guestPhone: '06 12 34 56 78' }, 'email'],
		['a mobile alone', { guestPhone: '06 12 34 56 78' }, 'sms'],
		['a mobile alone, texts chosen', { guestPhone: '+44 7700 900123', notificationPreference: 'sms' }, 'sms'],
		['a landline alone', { guestPhone: '01 23 45 67 89' }, 'none'],
		['a mobile that asked for emails only', { guestPhone: '06 12 34 56 78', notificationPreference: 'email' }, 'none'],
		['nothing', {}, 'none'],
	])('%s: %s', (_what, contact, reach) => {
		expect(guestReach({ ...guest, ...contact })).toBe(reach);
	});

	it('writes by both when it can', () => {
		expect(guestChannels({ ...guest, guestEmail: 'a@example.com', guestPhone: '06 12 34 56 78' })).toEqual({ email: true, sms: true });
	});

	it('says that nobody is written to when nothing can leave', () => {
		const held = { giftCard: 0, bankCard: 0, lost: 3000, giftCardRefusal: 'expired' as const };
		expect(refundNoticeFr('email', { stays: false, held })).toBe(
			'Rien ne part d’ici : ce montant sera à rendre autrement, et le client n’est pas prévenu.'
		);
	});
});
