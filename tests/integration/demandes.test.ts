// @vitest-environment node
//
// Issue 069 — « Privatisation » on the contact form and the « Demandes »
// inbox. A private-event submission stores the extra fields; the inbox hides
// honeypot-flagged submissions and filters by type and status; status and
// note updates work; the sidebar badge counts only « nouvelle » demandes.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { auditLog, contactSubmissions, events as eventsTable, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

const sendContactEmail = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/lib/server/services/email', () => ({
	sendContactEmail,
}));

const load = async () => await import('../../src/lib/server/services/contact');

beforeEach(async () => {
	await setupTestDatabase();
	vi.clearAllMocks();
});

afterAll(async () => {
	await closeTestDatabase();
});

describe('privatisation demandes (issue 069)', () => {
	it('stores the privatisation fields and sends them in the alert email', async () => {
		const submission = await (await load()).createContactSubmission({
			name: 'Jane Doe',
			email: 'jane@example.com',
			company: null,
			inquiryType: 'private_event',
			message: 'We would like to privatise the studio for our gala.',
			occasion: 'Gala annuel',
			preferredDates: 'juin ou septembre',
			guestCount: 80,
			budget: '5 000 €',
			honeypot: null,
			ipAddress: '127.0.0.1',
			userAgent: 'test',
		});

		expect(submission.occasion).toBe('Gala annuel');
		expect(submission.preferredDates).toBe('juin ou septembre');
		expect(submission.guestCount).toBe(80);
		expect(submission.budget).toBe('5 000 €');
		expect(submission.status).toBe('new');

		expect(sendContactEmail).toHaveBeenCalledTimes(1);
		const emailData = sendContactEmail.mock.calls[0][0];
		expect(emailData.occasion).toBe('Gala annuel');
		expect(emailData.guestCount).toBe(80);
		expect(emailData.budget).toBe('5 000 €');
	});

	it('existing rows and new ones default to status nouvelle', async () => {
		await testDb.insert(contactSubmissions).values({
			name: 'Old Visitor',
			email: 'old@example.com',
			inquiryType: 'other',
			message: 'A pre-existing message.',
		});
		const demandes = await (await load()).listDemandes({});
		const old = demandes.find((d) => d.email === 'old@example.com');
		expect(old?.status).toBe('new');
	});

	it('hides honeypot-flagged submissions from the inbox and the badge', async () => {
		await testDb.insert(contactSubmissions).values([
			{
				name: 'Real',
				email: 'real@example.com',
				inquiryType: 'private_event',
				message: 'A real demande.',
			},
			{
				name: 'Bot',
				email: 'bot@example.com',
				inquiryType: 'other',
				message: 'Spam message.',
				honeypot: 'http://spam.example',
			},
		]);

		const demandes = await (await load()).listDemandes({});
		expect(demandes).toHaveLength(1);
		expect(demandes[0].email).toBe('real@example.com');

		expect(await (await load()).countNewDemandes()).toBe(1);
	});

	it('filters by inquiry type and status', async () => {
		const [privateOne] = await testDb
			.insert(contactSubmissions)
			.values([
				{
					name: 'A',
					email: 'a@example.com',
					inquiryType: 'private_event',
					message: 'Privatisation.',
				},
				{
					name: 'B',
					email: 'b@example.com',
					inquiryType: 'other',
					message: 'Autre demande.',
				},
			])
			.returning();

		expect((await (await load()).listDemandes({ inquiryType: 'private_event' })).map((d) => d.email)).toEqual([
			'a@example.com',
		]);

		await (await load()).updateDemande(privateOne.id, { status: 'quote_sent' });
		expect((await (await load()).listDemandes({ status: 'new' })).map((d) => d.email)).toEqual(['b@example.com']);
		expect((await (await load()).listDemandes({ status: 'quote_sent' })).map((d) => d.email)).toEqual([
			'a@example.com',
		]);
	});

	it('updates the status and the private note', async () => {
		const [row] = await testDb
			.insert(contactSubmissions)
			.values({
				name: 'C',
				email: 'c@example.com',
				inquiryType: 'private_event',
				message: 'Privatisation en mars.',
			})
			.returning();

		expect(await (await load()).countNewDemandes()).toBe(1);

		const updated = await (await load()).updateDemande(row.id, {
			status: 'discussing',
			adminNote: 'Rappeler la semaine prochaine.',
		});
		expect(updated.status).toBe('discussing');
		expect(updated.adminNote).toBe('Rappeler la semaine prochaine.');

		// The badge no longer counts the demande.
		expect(await (await load()).countNewDemandes()).toBe(0);

		await expect((await load()).updateDemande(row.id, { status: 'nope' })).rejects.toThrow('Choisissez un statut dans la liste.');
	});

	it('creates a Draft Event from a privatisation demande, links it, and only once (issue 070)', async () => {
		const [row] = await testDb
			.insert(contactSubmissions)
			.values({
				name: 'Marc Dupont',
				email: 'marc@example.com',
				company: 'Acme',
				inquiryType: 'private_event',
				message: 'Soirée de fin d\u2019année.',
				occasion: 'Gala annuel',
				preferredDates: 'juin',
				guestCount: 80,
				budget: '5 000 €',
			})
			.returning();

		const { event, created } = await (await load()).createEventFromDemande(row.id);
		expect(created).toBe(true);
		expect(event.visibility).toBe('draft');
		expect(event.titleFr).toBe('Gala annuel');
		expect(event.internalNotes).toContain('marc@example.com');
		expect(event.internalNotes).toContain('Gala annuel');
		expect(event.internalNotes).toContain('juin');
		expect(event.internalNotes).toContain('80');
		expect(event.internalNotes).toContain('5 000 €');
		expect(event.internalNotes).toContain(`/admin/demandes/${row.id}`);
		expect(event.internalNotes).toContain('Privé');

		const demande = await (await load()).getContactSubmissionById(row.id);
		expect(demande.eventId).toBe(event.id);
		expect(demande.status).toBe('discussing');

		// A second call returns the same Event and creates nothing.
		const again = await (await load()).createEventFromDemande(row.id);
		expect(again.created).toBe(false);
		expect(again.event.id).toBe(event.id);
		const [{ value: eventCount }] = await testDb
			.select({ value: count() })
			.from(eventsTable);
		expect(Number(eventCount)).toBe(1);
	});

	it('falls back to the « Privatisation — <name> » title and refuses non-privatisation demandes', async () => {
		const [noOccasion] = await testDb
			.insert(contactSubmissions)
			.values({
				name: 'Jane Doe',
				email: 'jane@example.com',
				inquiryType: 'private_event',
				message: 'Soirée privée.',
			})
			.returning();
		const { event } = await (await load()).createEventFromDemande(noOccasion.id);
		expect(event.titleFr).toBe('Privatisation — Jane Doe');

		const [other] = await testDb
				.insert(contactSubmissions)
				.values({
					name: 'Other',
					email: 'other@example.com',
					inquiryType: 'collaboration',
					message: 'Bonjour.',
				})
				.returning();
		await expect((await load()).createEventFromDemande(other.id)).rejects.toMatchObject({
			name: 'CreateEventFromDemandeError',
		});
	});
});

describe('demandes search, filters and sort (issue 074)', () => {
	it('searches case-insensitively over name, email, company and message', async () => {
		await testDb.insert(contactSubmissions).values([
			{ name: 'Marie Curie', email: 'marie@example.com', inquiryType: 'other', message: 'Bonjour.' },
			{ name: 'Paul', email: 'paul@example.com', company: 'ACME Corp', inquiryType: 'other', message: 'Salut.' },
			{ name: 'Zoé', email: 'zoe@example.com', inquiryType: 'other', message: 'Un Gala en juin.' },
		]);

		expect((await (await load()).listDemandes({ search: 'MARIE' })).map((d) => d.email)).toEqual(['marie@example.com']);
		expect((await (await load()).listDemandes({ search: 'paul@' })).map((d) => d.email)).toEqual(['paul@example.com']);
		expect((await (await load()).listDemandes({ search: 'acme' })).map((d) => d.email)).toEqual(['paul@example.com']);
		expect((await (await load()).listDemandes({ search: 'gala' })).map((d) => d.email)).toEqual(['zoe@example.com']);
		expect(await (await load()).listDemandes({ search: 'introuvable' })).toHaveLength(0);
	});

	it('reads punctuation as a space, never as a wildcard', async () => {
		await testDb.insert(contactSubmissions).values([
			{ name: 'Under_score', email: 'us@example.com', inquiryType: 'other', message: 'Tiret bas.' },
			{ name: 'Back\\slash', email: 'bs@example.com', inquiryType: 'other', message: 'Antislash.' },
			{ name: 'Any', email: 'any@example.com', inquiryType: 'other', message: 'abcdef' },
		]);

		expect((await (await load()).listDemandes({ search: 'Under_' })).map((d) => d.email)).toEqual(['us@example.com']);
		expect((await (await load()).listDemandes({ search: 'Back\\' })).map((d) => d.email)).toEqual(['bs@example.com']);
		expect((await (await load()).listDemandes({ search: '%def' })).map((d) => d.email)).toEqual(['any@example.com']);
	});

	it('finds without accents and in any order, the closest first, then in the order chosen', async () => {
		await testDb.insert(contactSubmissions).values([
			{ name: 'Philippe Garrigue', email: 'pg@example.com', inquiryType: 'other', message: 'Je suis céramiste.', createdAt: new Date('2026-01-01T10:00:00Z') },
			{ name: 'Anne', email: 'a@example.com', inquiryType: 'other', message: 'Une céramiste viendra.', createdAt: new Date('2026-01-03T10:00:00Z') },
			{ name: 'Bruno', email: 'b@example.com', inquiryType: 'other', message: 'Nos biocéramistes.', createdAt: new Date('2026-01-04T10:00:00Z') },
		]);
		const emails = async (options: { search: string; sort?: string }) =>
			(await (await load()).listDemandes(options)).map((d) => d.email);

		expect(await emails({ search: 'garrigue philippe' })).toEqual(['pg@example.com']);
		// « Bruno » has the word inside another: after the two that have it.
		expect(await emails({ search: 'ceramiste' })).toEqual(['a@example.com', 'pg@example.com', 'b@example.com']);
		expect(await emails({ search: 'ceramiste', sort: 'oldest' })).toEqual(['pg@example.com', 'a@example.com', 'b@example.com']);
	});

	it('filters by received period', async () => {
		const now = new Date();
		await testDb.insert(contactSubmissions).values([
			{
				name: 'Recent', email: 'recent@example.com', inquiryType: 'other',
				message: 'Récent.', createdAt: now, updatedAt: now,
			},
			{
				name: 'Ancient', email: 'ancient@example.com', inquiryType: 'other',
				message: 'Ancien.', createdAt: new Date(now.getTime() - 40 * 24 * 3600 * 1000),
			},
		]);

		const recentOnly = await (await load()).listDemandes({
			receivedFrom: new Date(now.getTime() - 7 * 24 * 3600 * 1000),
		});
		expect(recentOnly.map((d) => d.email)).toEqual(['recent@example.com']);

		const ancientOnly = await (await load()).listDemandes({
			receivedTo: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
		});
		expect(ancientOnly.map((d) => d.email)).toEqual(['ancient@example.com']);
	});

	it('filters by lien à un événement, ignoring unknown values', async () => {
		const [withEvent] = await testDb
			.insert(contactSubmissions)
			.values({ name: 'L', email: 'l@example.com', inquiryType: 'private_event', message: 'Privatisation.' })
			.returning();
		await testDb.insert(contactSubmissions).values({
			name: 'N', email: 'n@example.com', inquiryType: 'other', message: 'Autre.',
		});
		await (await load()).createEventFromDemande(withEvent.id);

		expect((await (await load()).listDemandes({ linked: 'yes' })).map((d) => d.email)).toEqual(['l@example.com']);
		expect((await (await load()).listDemandes({ linked: 'no' })).map((d) => d.email)).toEqual(['n@example.com']);
		expect((await (await load()).listDemandes({ linked: 'maybe' })).map((d) => d.email).sort()).toEqual([
			'l@example.com',
			'n@example.com',
		]);
	});

	it('sorts by recent, oldest and last modified, ignoring unknown values', async () => {
		const [a] = await testDb.insert(contactSubmissions).values({
			name: 'A', email: 'a@example.com', inquiryType: 'other', message: 'A',
			createdAt: new Date('2025-01-01T10:00:00Z'),
		}).returning();
		await testDb.insert(contactSubmissions).values({
			name: 'B', email: 'b@example.com', inquiryType: 'other', message: 'B',
			createdAt: new Date('2025-01-03T10:00:00Z'), updatedAt: new Date('2025-01-04T10:00:00Z'),
		});
		await testDb.insert(contactSubmissions).values({
			name: 'C', email: 'c@example.com', inquiryType: 'other', message: 'C',
			createdAt: new Date('2025-01-02T10:00:00Z'), updatedAt: new Date('2025-01-05T10:00:00Z'),
		});
		// A is modified after everything else was inserted.
		await testDb.update(contactSubmissions)
			.set({ updatedAt: new Date('2025-02-01T10:00:00Z') })
			.where(eq(contactSubmissions.id, a.id));

		expect((await (await load()).listDemandes({})).map((d) => d.email)).toEqual(['b@example.com', 'c@example.com', 'a@example.com']);
		expect((await (await load()).listDemandes({ sort: 'recent' })).map((d) => d.email)).toEqual(['b@example.com', 'c@example.com', 'a@example.com']);
		expect((await (await load()).listDemandes({ sort: 'oldest' })).map((d) => d.email)).toEqual(['a@example.com', 'c@example.com', 'b@example.com']);
		expect((await (await load()).listDemandes({ sort: 'modified' })).map((d) => d.email)).toEqual(['a@example.com', 'c@example.com', 'b@example.com']);
		expect((await (await load()).listDemandes({ sort: 'nonsense' })).map((d) => d.email)).toEqual(['b@example.com', 'c@example.com', 'a@example.com']);
	});

	it('moves updatedAt on status and note change', async () => {
		const [row] = await testDb
			.insert(contactSubmissions)
			.values({ name: 'D', email: 'd@example.com', inquiryType: 'other', message: 'Demande.' })
			.returning();
		expect(row.updatedAt.getTime()).toBeGreaterThanOrEqual(row.createdAt.getTime() - 1000);

		await testDb.update(contactSubmissions)
			.set({ createdAt: new Date('2025-01-01T10:00:00Z'), updatedAt: new Date('2025-01-01T10:00:00Z') })
			.where(eq(contactSubmissions.id, row.id));

		const afterStatus = await (await load()).updateDemande(row.id, { status: 'discussing' });
		expect(afterStatus.updatedAt.getTime()).toBeGreaterThan(new Date('2025-01-02T00:00:00Z').getTime());

		const afterNote = await (await load()).updateDemande(row.id, { adminNote: 'Rappeler.' });
		expect(afterNote.updatedAt.getTime()).toBeGreaterThanOrEqual(afterStatus.updatedAt.getTime());
	});
});

describe('« Créer l’événement » saves the note and the status first', () => {
	/** The action, sent with what the form of the page holds. */
	async function createEvent(id: string, fields: Record<string, string>) {
		const [admin] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Roux', passwordHash: 'x', role: 'admin' })
			.returning();
		const body = new FormData();
		// An answer to the window is sent with the form; a test may send another.
		for (const [name, value] of Object.entries({ payment: 'online', ...fields })) body.set(name, value);
		const { actions } = await import('../../src/routes/(admin)/admin/demandes/[id]/+page.server');
		try {
			return await actions.createEvent!({
				locals: { user: { id: admin.id, role: 'admin' } },
				params: { id },
				request: new Request('http://x/admin/demandes?/createEvent', { method: 'POST', body }),
			} as never);
		} catch (redirect) {
			return redirect as { status: number; location: string };
		}
	}
	const demande = async () =>
		(
			await testDb
				.insert(contactSubmissions)
				.values({ name: 'Marc', email: 'marc@example.com', inquiryType: 'private_event', message: 'Un gala.' })
				.returning()
		)[0];
	const events = async () => Number((await testDb.select({ value: count() }).from(eventsTable))[0].value);
	const stored = async (id: string) => (await testDb.select().from(contactSubmissions).where(eq(contactSubmissions.id, id)))[0];

	it('writes a demande in the Journal when its note or its status changes, not otherwise', async () => {
		const { id } = await demande();
		const [admin] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Roux', passwordHash: 'x', role: 'admin' })
			.returning();
		const { actions } = await import('../../src/routes/(admin)/admin/demandes/[id]/+page.server');
		const save = (fields: Record<string, string>) =>
			actions.save!({
				locals: { user: { id: admin.id, role: 'admin' } },
				params: { id },
				request: new Request('http://x/admin/demandes?/save', { method: 'POST', body: new URLSearchParams(fields) }),
			} as never);
		const written = async () => (await testDb.select().from(auditLog).where(eq(auditLog.entityId, id))).length;

		await save({ status: 'new', adminNote: '' });
		expect(await written()).toBe(0);
		await save({ status: 'new', adminNote: 'Rappeler lundi' });
		await save({ status: 'new', adminNote: 'Rappeler lundi' });
		expect(await written()).toBe(1);
		await save({ status: 'discussing', adminNote: 'Rappeler lundi' });
		expect(await written()).toBe(2);
	});

	it('keeps the note typed, and moves a new demande to « en discussion »', async () => {
		const { id } = await demande();
		const answer = await createEvent(id, { adminNote: 'Devis signé, acompte reçu', status: 'new' });

		expect(answer).toMatchObject({ status: 303, location: expect.stringContaining('/admin/events/') });
		expect(await stored(id)).toMatchObject({ adminNote: 'Devis signé, acompte reçu', status: 'discussing' });
		expect(await events()).toBe(1);
	});

	it.each([
		['quote_sent', 'quote_sent'],
		['confirmed', 'confirmed'],
		['lost', 'discussing'],
	])('never takes a demande back: « %s » becomes « %s »', async (status, after) => {
		const { id } = await demande();
		await createEvent(id, { adminNote: '', status });

		expect(await stored(id)).toMatchObject({ status: after, eventId: expect.any(String) });
	});

	it.each([
		['online', 'percent', 100],
		['deposit', 'percent', 30],
		['on_site', 'none', 0],
	])('the answer « %s » gives the Event its Deposit rule', async (payment, depositType, depositValue) => {
		const { id } = await demande();
		await createEvent(id, { adminNote: '', status: 'new', payment });

		const [event] = await testDb.select().from(eventsTable);
		expect(event).toMatchObject({ depositType, depositValue });
	});

	it.each(['free', 'past', ''])('keeps the note and creates nothing when the answer is « %s »', async (payment) => {
		const { id } = await demande();
		const answer = await createEvent(id, { adminNote: 'Rappeler.', status: 'new', payment });

		expect(answer).toMatchObject({ status: 400, data: { createError: expect.any(String) } });
		expect(await events()).toBe(0);
		expect(await stored(id)).toMatchObject({ adminNote: 'Rappeler.', eventId: null });
	});

	it('creates nothing when the note cannot be saved', async () => {
		const { id } = await demande();
		const answer = await createEvent(id, { adminNote: 'x'.repeat(5001), status: 'new' });

		expect(answer).toMatchObject({ status: 400, data: { createError: expect.stringContaining('n’est pas créé') } });
		expect(await events()).toBe(0);
		expect(await stored(id)).toMatchObject({ adminNote: null, status: 'new', eventId: null });
	});
});
