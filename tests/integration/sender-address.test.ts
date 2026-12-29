// @vitest-environment node
//
// « Adresse expéditeur »: only an address of Germinal's domain, kept once a test email has left
// from it. Real test database; only the email service is replaced.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { users } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();
const send = vi.hoisted(() => vi.fn());

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		MAINTENANCE_MODE: false,
		BREVO_API_KEY: 'key',
		SMTP_FROM_EMAIL: 'noreply@germinalstudio.co',
		SMTP_FROM_NAME: 'Germinal',
		CONTACT_EMAIL: 'replies@germinalstudio.co',
	},
	isBrevoConfigured: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/services/brevo', () => ({ sendBrevoEmail: send }));

let locals: never;

beforeEach(async () => {
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Admin', passwordHash: 'x', role: 'admin' })
		.returning();
	locals = { user: admin } as never;
	await (await settings()).updateSenderEmail('former@germinalstudio.co');
	send.mockReset().mockResolvedValue('id');
});
afterAll(async () => {
	await closeTestDatabase();
});

const settings = () => import('../../src/lib/server/services/site-settings');
const page = () => import('../../src/routes/(admin)/admin/settings/+page.server');
const kept = async () => (await (await settings()).getSiteSettings())?.senderEmail;

async function save(senderEmail: string) {
	const request = new Request('https://admin.germinalstudio.co/admin/settings', {
		method: 'POST',
		body: new URLSearchParams({ senderEmail }),
	});
	return (await page()).actions.updateSenderEmail({ request, locals } as never) as Promise<Record<string, any>>;
}

const ELSEWHERE = 'Utilisez une adresse en @germinalstudio.co. Les autres seraient refusées.';

describe('saving the sender address', () => {
	it.each(['bonjour@gmail.com', 'x@mail.germinalstudio.co', 'x@germinalstudio.co.example.com', 'x@notgerminalstudio.co'])(
		'refuses %s under the field, sends nothing and keeps the former one',
		async (address) => {
			expect(await save(address)).toMatchObject({ status: 400, data: { field: 'senderEmail', error: ELSEWHERE } });
			expect(send).not.toHaveBeenCalled();
			expect(await kept()).toBe('former@germinalstudio.co');
		}
	);

	it.each(['', '   ', 'bonjour'])('refuses %j under the field', async (address) => {
		expect(await save(address)).toMatchObject({ status: 400, data: { field: 'senderEmail' } });
		expect(await kept()).toBe('former@germinalstudio.co');
	});

	it('sends a test from the new address to the Admin signed in, then keeps it', async () => {
		let keptWhenSent: string | null | undefined;
		send.mockImplementation(async () => {
			keptWhenSent = await kept();
			return 'id';
		});
		expect(await save(' Bonjour@GerminalStudio.co ')).toEqual({ success: 'Email de test envoyé à votre adresse.' });
		expect(send).toHaveBeenCalledOnce();
		expect(send.mock.calls[0][1]).toMatchObject({
			sender: { email: 'bonjour@germinalstudio.co' },
			to: [{ email: (locals as { user: { email: string } }).user.email }],
		});
		expect(keptWhenSent).toBe('former@germinalstudio.co');
		expect(await kept()).toBe('bonjour@germinalstudio.co');
	});

	it('keeps the former one when the test email does not leave', async () => {
		send.mockRejectedValue(new Error('Brevo answered 401'));
		expect(await save('bonjour@germinalstudio.co')).toMatchObject({
			data: { field: 'senderEmail', error: 'L’email de test n’est pas parti : l’ancienne adresse est gardée.' },
		});
		expect(await kept()).toBe('former@germinalstudio.co');
	});

	it('keeps the server’s own address as no other one', async () => {
		await save('NoReply@germinalstudio.co');
		expect(await kept()).toBeNull();
	});

	it('goes back to the default without sending anything', async () => {
		await (await page()).actions.resetSenderEmail({ locals } as never);
		expect(await kept()).toBeNull();
		expect(send).not.toHaveBeenCalled();
	});

	it('gives the page the address of the server and the one where replies go', async () => {
		expect(await (await page()).load({ locals } as never)).toMatchObject({
			defaultSender: 'noreply@germinalstudio.co',
			contactEmail: 'replies@germinalstudio.co',
		});
	});
});
