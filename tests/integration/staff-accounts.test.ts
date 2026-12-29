// @vitest-environment node
/**
 * « Créer le compte », in Équipe > Staff: the invitation leaves by email or by
 * SMS, and the answer says which one it was. When the text does not leave,
 * the invitation goes by email, and nobody reads that a text was sent.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, like, ne } from 'drizzle-orm';
import { users } from '../../src/lib/server/db/schema';
import { hashResetToken } from '../../src/lib/server/utils/password';
import { closeTestDatabase, getTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const text = vi.hoisted(() => ({ isTwilioEnabled: vi.fn(), sendStaffInviteSMS: vi.fn() }));
const sendStaffInviteEmail = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/server/services/sms', () => text);
vi.mock('../../src/lib/server/services/email', () => ({
	sendStaffInviteEmail,
	sendAdminInviteEmail: vi.fn(),
	sendStaffPasswordResetEmail: vi.fn(),
	sendAdminPasswordResetEmail: vi.fn(),
}));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));

const EMAIL_PREFIX = 'staff-accounts-test-';
const email = `${EMAIL_PREFIX}rose@example.com`;

const admin = { id: '45454545-4545-4545-8545-454545454545', email: `${EMAIL_PREFIX}admin@example.com`, role: 'admin' as const };

const cleanUsers = () => testDb.delete(users).where(like(users.email, `${EMAIL_PREFIX}%`));
/** Those that were made: the Admin who makes them aside. */
const accounts = () => testDb.select().from(users).where(and(like(users.email, `${EMAIL_PREFIX}%`), ne(users.id, admin.id)));

beforeEach(async () => {
	vi.clearAllMocks();
	text.isTwilioEnabled.mockReturnValue(true);
	text.sendStaffInviteSMS.mockResolvedValue(undefined);
	sendStaffInviteEmail.mockResolvedValue(undefined);
	await cleanUsers();
	await testDb.insert(users).values({ ...admin, firstName: 'Livia', lastName: 'Zeller', passwordHash: 'unused' });
});
afterAll(async () => {
	await cleanUsers();
	await closeTestDatabase();
});

async function createAccount(inviteMethod: 'email' | 'sms', phone: string) {
	const { POST } = await import('../../src/routes/api/admin/team/staff/+server');
	const body = new FormData();
	for (const [name, value] of Object.entries({ firstName: 'Rose', lastName: 'Martel', email, phone, inviteMethod })) body.set(name, value);
	const response = (await POST({
		request: new Request('http://admin.localhost/api/admin/team/staff', { method: 'POST', body }),
		locals: { user: admin },
	} as any)) as Response;
	return { status: response.status, said: await response.json() };
}

describe('an invitation by SMS', () => {
	it('leaves for the number as Twilio needs it, alone, and the answer reads it back', async () => {
		const { status, said } = await createAccount('sms', '06.12.34.56.78');

		expect(status).toBe(201);
		expect(said).toEqual({ success: 'Invitation envoyée par SMS au +33 6 12 34 56 78'.replaceAll(/(?<=[+\d]) (?=\d)/g, '\u00a0') });
		expect(sendStaffInviteEmail).not.toHaveBeenCalled();

		// The number stays as it was typed; the link in the text opens the account.
		const [account] = await accounts();
		expect(account).toMatchObject({ phone: '06.12.34.56.78', role: 'staff' });
		expect(text.sendStaffInviteSMS).toHaveBeenCalledExactlyOnceWith({ phone: '+33612345678', firstName: 'Rose', resetToken: expect.any(String) });
		expect(hashResetToken(text.sendStaffInviteSMS.mock.calls[0][0].resetToken)).toBe(account.passwordResetToken);
	});

	it.each([
		['Twilio refuses it', () => text.sendStaffInviteSMS.mockRejectedValue(new Error('21408'))],
		['texts are switched off', () => text.isTwilioEnabled.mockReturnValue(false)],
	])('goes by email instead when %s, and the answer says so', async (_when, prepare) => {
		prepare();
		const { status, said } = await createAccount('sms', '06 12 34 56 78');

		expect(status).toBe(201);
		expect(said).toEqual({ warning: `Le compte de Rose Martel est créé, et l’invitation est partie par email à ${email}.` });
		expect(sendStaffInviteEmail).toHaveBeenCalledOnce();
		const [account] = await accounts();
		expect(hashResetToken(sendStaffInviteEmail.mock.calls[0][0].resetToken)).toBe(account.passwordResetToken);
	});

	it.each([
		['', 'Il faut un numéro de mobile pour envoyer un SMS.'],
		['01 42 68 53 00', 'Un fixe ne reçoit pas de SMS : il faut un mobile.'],
		['06 12 34', 'Numéro non valide.'],
	])('is refused for « %s », and no account is made', async (phone, reason) => {
		const { status, said } = await createAccount('sms', phone);

		expect(status).toBe(400);
		expect(said.error).toContain(reason);
		expect(await accounts()).toEqual([]);
		expect(text.sendStaffInviteSMS).not.toHaveBeenCalled();
	});
});

describe('an invitation by email', () => {
	it.each([
		['01 42 68 53 00', '01 42 68 53 00'],
		['  ', null],
	])('leaves with « %s » as the phone number, and no text does', async (typed, kept) => {
		const { status, said } = await createAccount('email', typed);

		expect(status).toBe(201);
		expect(said).toEqual({ success: `Invitation envoyée à ${email}` });
		expect(sendStaffInviteEmail).toHaveBeenCalledOnce();
		expect(text.sendStaffInviteSMS).not.toHaveBeenCalled();
		expect((await accounts())[0].phone).toBe(kept);
	});

	it('is refused with a number that nobody can call', async () => {
		expect((await createAccount('email', '12')).status).toBe(400);
		expect(await accounts()).toEqual([]);
	});
});
