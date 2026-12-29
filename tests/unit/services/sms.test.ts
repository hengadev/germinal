// @vitest-environment node
/**
 * How a text message leaves, whichever it is: for the number as Twilio needs
 * it, however it was typed, and in two parts at most, since each one is paid.
 * A stand-in takes Twilio's place: nothing is sent.
 */
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/server/env', () => ({
	env: {
		PUBLIC_URL: 'https://germinalstudio.co',
		CONTACT_EMAIL: 'contact@germinalstudio.co',
		TWILIO_ACCOUNT_SID: 'AC-account',
		TWILIO_API_KEY_SID: 'SK-key',
		TWILIO_API_KEY_SECRET: 'secret',
		TWILIO_PHONE_NUMBER: 'Germinal',
	},
}));

vi.mock('../../../src/lib/server/logger', () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import * as sms from '../../../src/lib/server/services/sms';
import { logger } from '../../../src/lib/server/logger';

// The service asks Node for Twilio, not Vite: that is where its place is taken.
const { cache, resolve } = createRequire(import.meta.url);
const create = vi.fn(async (_message: { to: string; from: string; body: string }) => ({}));
const twilio = vi.fn((..._settings: unknown[]) => ({ messages: { create } }));
cache[resolve('twilio')] = { exports: twilio } as unknown as NodeJS.Module;

const token = 'a1'.repeat(32);
const event = { id: '097da27c-745e-457f-8f87-1129df90a32e', titleFr: 'Dîner d’été — Germinal', titleEn: 'Summer dinner — Germinal' };
const seating = { event, sessionStartTime: new Date('2027-01-22T18:30:00Z'), timeZone: 'Europe/Paris' };
const refund = { name: 'François Núñez', event, amount: 7200, currency: 'EUR' };
const work = { firstName: 'Théo', event: { id: event.id, title: 'Dîner d’été — Germinal', dates: '22–24 janvier 2027' } };

type Lang = 'fr' | 'en';
/** The ten texts of the app, three of them in both their forms, with names and titles as people write them. */
const TEXTS: [string, (phone: string, locale?: Lang) => Promise<unknown>][] = [
	['ticket', (phone, locale) => sms.sendTicketConfirmationSMS({ ...seating, phone, locale, guestName: 'François Núñez', accessToken: token })],
	['reminder', (phone, locale) => sms.sendEventReminderSMS({ ...seating, phone, locale, guestName: 'François Núñez', accessToken: token, daysUntil: 7 })],
	['ticket sent again', (phone, locale) => sms.sendTicketReminderSMS({ ...seating, phone, locale, name: 'François Núñez', eventTime: seating.sessionStartTime })],
	['ticket sent again without an email', (phone, locale) => sms.sendTicketReminderSMS({ ...seating, phone, locale, name: 'François Núñez', eventTime: seating.sessionStartTime, accessToken: token })],
	['cancellation', (phone, locale) => sms.sendCancellationSMS({ ...seating, phone, locale, name: 'François Núñez' })],
	['refund', (phone, locale) => sms.sendRefundSMS({ ...refund, phone, locale })],
	['refund of a booking that stays', (phone, locale) => sms.sendRefundSMS({ ...refund, phone, locale, reservationState: 'valid' })],
	['waitlist', (phone) => sms.sendWaitlistNotificationSMS({ ...seating, phone, name: 'François Núñez', kind: 'dinner', free: 1 })],
	['waitlist of a full meal', (phone) => sms.sendWaitlistNotificationSMS({ ...seating, phone, name: 'François Núñez', kind: 'dinner', free: 0 })],
	['staff invitation', (phone) => sms.sendStaffInviteSMS({ phone, firstName: 'Théo', resetToken: token })],
	['staff password', (phone) => sms.sendStaffPasswordResetSMS({ phone, resetToken: token })],
	['staff assignment', (phone) => sms.sendStaffAssignmentSMS({ ...work, phone, roleName: 'Salle' })],
	['staff task', (phone) => sms.sendTaskAssignmentSMS({ ...work, phone, taskTitle: 'Dresser les tables', deadline: 'vendredi 22 janvier 2027 à 17:00' })],
];

/** What Twilio counts, and is paid for: 160 characters alone or 153 in each part, 70 or 67 with one sign out of its basic alphabet. */
function parts(message: string): number {
	const basic = /^[@£$¥èéùìòÇ\nØøÅåÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà_^{}\\[~\]|€]*$/.test(message);
	const length = message.length + (basic ? (message.match(/[\^{}\\[~\]|€]/g)?.length ?? 0) : 0);
	const [alone, each] = basic ? [160, 153] : [70, 67];
	return length <= alone ? 1 : Math.ceil(length / each);
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe.each(TEXTS)('the text « %s »', (_name, send) => {
	it('leaves for the number, however it was typed', async () => {
		await send('06.12.34.56.78');
		await send('+44 (0)7700 900123');

		expect(create.mock.calls.map(([{ to, from }]) => [to, from])).toEqual([
			['+33612345678', 'Germinal'],
			['+447700900123', 'Germinal'],
		]);
	});

	it('does not leave for a landline, and the log says so without the number', async () => {
		await send('01 42 68 53 00');

		expect(create).not.toHaveBeenCalled();
		expect(logger.warn).toHaveBeenCalledOnce();
		expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toMatch(/42\D*68/);
	});

	it('says first who is writing, and takes two parts at most, in both languages', async () => {
		for (const locale of ['fr', 'en'] as const) await send('06 12 34 56 78', locale);

		expect(create).toHaveBeenCalledTimes(2);
		for (const [{ body }] of create.mock.calls) {
			expect(body).toMatch(/^Germinal ?: /);
			expect(parts(body)).toBeLessThanOrEqual(2);
		}
	});

	it('fails with Twilio, for whoever asked to know it', async () => {
		create.mockRejectedValueOnce(new Error('21408: country not opened'));
		await expect(send('06 12 34 56 78')).rejects.toThrow('21408');
	});
});

it.each(TEXTS.filter(([name]) => /^(ticket|waitlist)/.test(name)))('the text « %s » says whether it left', async (_name, send) => {
	expect(await send('06 12 34 56 78')).toBe(true);
	expect(await send('01 42 68 53 00')).toBe(false);
});

it('gives Twilio ten seconds to answer, not its own thirty: an admin may be waiting', async () => {
	vi.resetModules();
	const { sendSMS } = await import('../../../src/lib/server/services/sms');
	await sendSMS({ to: '+33612345678', message: 'Bonjour' });

	expect(twilio).toHaveBeenCalledExactlyOnceWith('SK-key', 'secret', expect.objectContaining({ accountSid: 'AC-account', timeout: 10_000 }));
});

describe('plainLetters', () => {
	it.each([
		['Dîner d’été — Maison Orsay', "Diner d'été - Maison Orsay"],
		['Réservation à 19:30, bœuf « façon grand-mère »…', 'Réservation à 19:30, boeuf "facon grand-mère"...'],
		['Salle n° 2, invité·e·s, rendez\u2011vous', 'Salle no 2, invité.e.s, rendez-vous'],
		// Letters a Mac writes in two signs, the accent apart.
		['Se\u0301ance', 'Séance'],
		// The space before « € » and « : » in French.
		['72,00\u00a0€\u202f: payé', '72,00 € : payé'],
	])('writes « %s » with the letters that cost less', (written, sent) => {
		expect(sms.plainLetters(written)).toBe(sent);
	});

	it.each(['Bonjour Ελένη, à l’entrée', 'مرحبا', 'Dîner 🎫'])('changes nothing in « %s », which has a sign with no simple form', (written) => {
		expect(sms.plainLetters(written)).toBe(written);
	});
});
