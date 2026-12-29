// @vitest-environment node
/**
 * The messages that let someone into the Staff app or the Admin app, by email
 * or SMS: the invitation, and the link to choose a password again. The team
 * reads the apps in French, and each app answers on its own subdomain only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const isBrevoConfigured = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/server/env', () => ({
	env: { PUBLIC_URL: 'https://germinalstudio.co' },
	isBrevoConfigured,
}));

vi.mock('../../../src/lib/server/logger', () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

const queueEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../../src/lib/server/jobs/process-email-queue', () => ({ queueEmail }));

import {
	sendAddressChangedEmails,
	sendAdminInviteEmail,
	sendAdminPasswordResetEmail,
	sendStaffInviteEmail,
	sendStaffPasswordResetEmail,
} from '../../../src/lib/server/services/email';
import { sendStaffInviteSMS, sendStaffPasswordResetSMS } from '../../../src/lib/server/services/sms';
import { logger } from '../../../src/lib/server/logger';

const resetToken = 'a1'.repeat(32);
const passwordPage = `https://staff.germinalstudio.co/staff/reset-password/${resetToken}`;
const adminPasswordPage = `https://admin.germinalstudio.co/admin/reset-password/${resetToken}`;
const staffApp = 'https://staff.germinalstudio.co/staff';
const adminApp = 'https://admin.germinalstudio.co/admin';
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
	isBrevoConfigured.mockReturnValue(true);
});

describe('emails', () => {
	it.each([
		['Staff', sendStaffInviteEmail, 'portail staff', 'un administrateur', staffApp, passwordPage],
		['Admin', sendAdminInviteEmail, 'back-office admin', 'un autre administrateur', adminApp, adminPasswordPage],
	])('the invitation is in French and leads to the %s app', async (_app, send, name, helper, home, page) => {
		await send(jeanne);
		const { recipient, subject, textBody, htmlBody } = queueEmail.mock.calls[0][0];

		expect(recipient).toBe('jeanne@example.com');
		expect(subject).toBe(`Votre compte sur le ${name} de Germinal`);
		expect(htmlBody).toContain('<html lang="fr">');
		expect(htmlBody).toContain(`<a href="${page}"`);
		for (const body of [textBody, htmlBody]) {
			expect(body).toContain('Bonjour Jeanne,');
			expect(body).toContain(`Ce lien est valable 7 jours. Passé ce délai, demandez-en un nouveau à ${helper}.`);
		}
		expect(links(textBody)).toEqual([home, page].sort());
		expect(links(htmlBody)).toEqual([new URL(home).origin, home, page].sort());
	});

	it.each([
		['Staff', sendStaffPasswordResetEmail, 'portail staff', passwordPage],
		['Admin', sendAdminPasswordResetEmail, 'back-office admin', adminPasswordPage],
	])('a new link to choose a password is in French and leads to the %s app', async (_app, send, name, page) => {
		await send(jeanne);
		const { recipient, subject, textBody, htmlBody } = queueEmail.mock.calls[0][0];

		expect(recipient).toBe('jeanne@example.com');
		expect(subject).toBe('Choisissez votre mot de passe - Germinal');
		expect(htmlBody).toContain('<html lang="fr">');
		expect(htmlBody).toContain(`<a href="${page}"`);
		for (const body of [textBody, htmlBody]) {
			expect(body).toContain(name);
			// Whoever missed the invitation has never had a password.
			expect(body).toContain('Si vous en avez déjà un, il reste valable d’ici là.');
			expect(body).toContain('Ce lien est valable 24 heures et remplace les précédents.');
			expect(links(body)).toEqual([page]);
		}
	});

	it.each([
		['staff', 'portail staff', staffApp],
		['admin', 'back-office admin', adminApp],
	] as const)('a new address is told to both, and the old one gets no link, nor the new address (%s)', async (role, name, home) => {
		await sendAddressChangedEmails({ firstName: 'Jeanne', role, oldEmail: 'jeane@example.com', newEmail: 'jeanne@example.com' });
		const sent = queueEmail.mock.calls.map(([email]) => email);
		expect(sent.map(({ recipient }) => recipient).sort()).toEqual(['jeane@example.com', 'jeanne@example.com']);
		for (const { recipient, textBody, htmlBody } of sent) {
			for (const body of [textBody, htmlBody]) {
				expect(body).toContain('Bonjour Jeanne,');
				expect(body).toContain(name);
				expect(body).toContain('prévenez un administrateur');
				expect(links(body)).toEqual(recipient === 'jeanne@example.com' ? [home] : []);
			}
			if (recipient === 'jeane@example.com') expect(htmlBody + textBody).not.toMatch(/jeanne@example\.com|href/);
		}
	});

	it('leave their link in the message alone: not in the log, nor beside the email in the queue', async () => {
		for (const send of [sendStaffInviteEmail, sendAdminInviteEmail, sendStaffPasswordResetEmail, sendAdminPasswordResetEmail]) {
			for (const configured of [true, false]) {
				isBrevoConfigured.mockReturnValue(configured);
				await send(jeanne);
			}
		}
		expect(queueEmail).toHaveBeenCalledTimes(4);
		for (const [email] of queueEmail.mock.calls) expect(JSON.stringify(email.metadata)).not.toContain(resetToken);
		expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(resetToken);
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
		['invitation', () => sendStaffInviteSMS({ phone: '+33612345678', ...jeanne }), 'bonjour Jeanne', '7 jours', [staffApp, passwordPage]],
		['new password', () => sendStaffPasswordResetSMS({ phone: '+33612345678', resetToken }), 'choisissez un nouveau mot de passe', '24 heures', [passwordPage]],
	] as const)('the %s is in French, leads to the Staff app, and takes two parts', async (_name, send, says, lasts, to) => {
		await send();
		const message = sentSMS();

		expect(message).toContain(says);
		expect(message).toContain(`lien valable ${lasts}`);
		expect(links(message)).toEqual(to);
		expect(message).toMatch(BASIC);
		expect(message.length).toBeLessThanOrEqual(2 * 153);
	});
});
