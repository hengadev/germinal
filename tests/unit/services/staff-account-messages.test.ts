// @vitest-environment node
/**
 * The messages that let a Staff member into the Staff app, by email or SMS:
 * the invitation, and the link to choose a new password. The team reads the
 * app in French, and the app answers on its own subdomain only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/server/env', () => ({
	env: { PUBLIC_URL: 'https://germinalstudio.co' },
	isBrevoConfigured: () => true,
}));

vi.mock('../../../src/lib/server/logger', () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

const queueEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../../src/lib/server/jobs/process-email-queue', () => ({ queueEmail }));

import { sendStaffInviteEmail, sendStaffPasswordResetEmail } from '../../../src/lib/server/services/email';
import { sendStaffInviteSMS, sendStaffPasswordResetSMS } from '../../../src/lib/server/services/sms';
import { logger } from '../../../src/lib/server/logger';

const resetToken = 'a1'.repeat(32);
const passwordPage = `https://staff.germinalstudio.co/staff/reset-password/${resetToken}`;
const staffApp = 'https://staff.germinalstudio.co/staff';
const jeanne = { firstName: 'Jeanne', lastName: 'Morel', email: 'jeanne@example.com', resetToken };

/** Every address in a message, once each. */
const links = (message: string) => [...new Set(message.match(/https?:\/\/[^\s"<]+/g))].sort();

/** Twilio is not configured in tests: sendSMS logs the message instead. */
function sentSMS(): string {
	const calls = vi.mocked(logger.info).mock.calls as unknown as [{ message?: string }][];
	return calls.find(([details]) => details?.message)![0].message!;
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe('emails', () => {
	it('the invitation is in French and leads to the Staff app', async () => {
		await sendStaffInviteEmail(jeanne);
		const { subject, textBody, htmlBody } = queueEmail.mock.calls[0][0];

		expect(subject).toBe('Votre compte sur le portail staff de Germinal');
		expect(htmlBody).toContain('<html lang="fr">');
		expect(htmlBody).toContain(`<a href="${passwordPage}"`);
		for (const body of [textBody, htmlBody]) {
			expect(body).toContain('Bonjour Jeanne,');
			expect(body).toContain('Ce lien est valable 24 heures.');
		}
		expect(links(textBody)).toEqual([staffApp, passwordPage]);
		expect(links(htmlBody)).toEqual(['https://staff.germinalstudio.co', staffApp, passwordPage]);
	});

	it('the new password is in French and leads to the Staff app', async () => {
		await sendStaffPasswordResetEmail(jeanne);
		const { subject, textBody, htmlBody } = queueEmail.mock.calls[0][0];

		expect(subject).toBe('Choisissez un nouveau mot de passe - Germinal');
		expect(htmlBody).toContain('<html lang="fr">');
		expect(htmlBody).toContain(`<a href="${passwordPage}"`);
		for (const body of [textBody, htmlBody]) {
			expect(body).toContain('votre mot de passe actuel reste valable');
			expect(links(body)).toEqual([passwordPage]);
		}
	});

	it('writes a first name as text, never as HTML', async () => {
		await sendStaffInviteEmail({ ...jeanne, firstName: '<b>Jeanne</b>' });
		expect(queueEmail.mock.calls[0][0].htmlBody).toContain('Bonjour &lt;b&gt;Jeanne&lt;/b&gt;,');
	});
});

describe('SMS', () => {
	/** The basic SMS alphabet: 153 characters per part. Any other letter leaves 67. */
	const BASIC = /^[@£$¥èéùìòÇ\nØøÅåÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà_]*$/;

	it.each([
		['invitation', () => sendStaffInviteSMS({ phone: '+33612345678', ...jeanne }), 'bonjour Jeanne', [staffApp, passwordPage]],
		['new password', () => sendStaffPasswordResetSMS({ phone: '+33612345678', resetToken }), 'choisissez un nouveau mot de passe', [passwordPage]],
	] as const)('the %s is in French, leads to the Staff app, and takes two parts', async (_name, send, says, to) => {
		await send();
		const message = sentSMS();

		expect(message).toContain(says);
		expect(message).toContain('lien valable 24 heures');
		expect(links(message)).toEqual(to);
		expect(message).toMatch(BASIC);
		expect(message.length).toBeLessThanOrEqual(2 * 153);
	});
});
