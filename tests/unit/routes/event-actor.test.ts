// @vitest-environment node
/**
 * The Journal says who changed the prices, the seats or an Event only if the editor's actions
 * and the API of the Events hand the signed-in Admin on to the services that write the lines.
 * What the services write with it is tested on a real database (journal-event-lines).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const services = vi.hoisted(() => ({
	createEvent: vi.fn(),
	updateEvent: vi.fn(),
	saveServiceSeatings: vi.fn(),
	savePricing: vi.fn(),
	saveExtras: vi.fn(),
}));

vi.mock('#lib/server/services/events.ts', () => ({
	createEvent: services.createEvent,
	updateEvent: services.updateEvent,
	touchEvent: vi.fn(),
	eventChangedAt: vi.fn(),
	SpotlightRequiresPublicError: class extends Error {},
}));
vi.mock('#lib/server/validators/events.ts', () => {
	const passes = { safeParse: (data: unknown) => ({ success: true, data }) };
	return { createEventSchema: passes, updateEventSchema: passes };
});

// The reading and the checking of the forms are not what is tried here.
vi.mock('#lib/server/services/event-schedule.ts', () => ({
	parsePickedDays: () => ({ ok: true, days: [] }),
	parseSeatingsPayload: () => ({ ok: true, services: [] }),
	parseVenueCapacity: () => ({ ok: true, venueCapacity: null }),
	getEventTimeZone: async () => 'Europe/Paris',
	loadSeatingsEditor: async () => [],
	saveEventSchedule: vi.fn(),
	saveBookingWindow: vi.fn(),
	saveServiceSeatings: services.saveServiceSeatings,
}));
vi.mock('#lib/server/services/seating-translation.ts', () => ({
	translateSeatings: async () => ({ value: [], translationFailed: false }),
}));
vi.mock('#lib/server/services/service-pricing.ts', () => ({
	parsePricingPayload: () => ({ ok: true, payload: { menus: [], drinkCards: [], services: [] } }),
	loadPricingEditor: async () => ({ services: [] }),
	eventHasReservations: async () => false,
	pricingPayloadErrorMessage: vi.fn(),
	savePricing: services.savePricing,
}));
vi.mock('#lib/server/services/pricing-translation.ts', () => ({
	translatePricing: async () => ({ value: {}, translationFailed: false }),
	translateExtras: async () => ({ value: [], translationFailed: false }),
}));
vi.mock('#lib/server/services/event-extras.ts', () => ({
	parseExtrasPayload: () => ({ ok: true, payload: { extras: [] } }),
	loadExtrasEditor: async () => [],
	extrasPayloadErrorMessage: vi.fn(),
	saveExtras: services.saveExtras,
}));
vi.mock('#lib/server/services/event-access.ts', () => ({ lastSeatingStartOf: async () => null }));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));

// The route reads `env` at import time; dotenv never overrides a variable that is already set.
process.env.USE_MOCK_DATA = 'false';

const locals = { user: { id: 'admin-1', role: 'admin' } };
const BY = { actorId: 'admin-1' };

const request = (body?: BodyInit) => new Request('http://x/', { method: 'POST', body });

async function editor(action: string, fields: Record<string, string>) {
	const { actions } = await import('../../../src/routes/(admin)/admin/events/[id]/+page.server');
	const form = new FormData();
	for (const [key, value] of Object.entries(fields)) form.set(key, value);
	return (actions as any)[action]({ request: request(form), params: { id: 'event-1' }, locals });
}

beforeEach(() => {
	vi.clearAllMocks();
	services.createEvent.mockResolvedValue({ id: 'event-1' });
	services.updateEvent.mockResolvedValue({ id: 'event-1' });
	services.saveServiceSeatings.mockResolvedValue({ removedSeatingIds: [], overlaps: [] });
	services.savePricing.mockResolvedValue({ menuIds: [], drinkCardIds: [] });
	services.saveExtras.mockResolvedValue({ extraIds: [] });
});

describe('who did it is handed on', () => {
	it('by « Dates & séances »', async () => {
		await editor('saveSeatings', {});

		expect(services.saveServiceSeatings).toHaveBeenCalledWith('event-1', [], null, BY);
	});

	it('by « Menus et tarifs », for the prices and for the extras', async () => {
		await editor('savePricing', { pricing: '{}', extras: '{}' });

		expect(services.savePricing).toHaveBeenCalledWith('event-1', {}, BY);
		expect(services.saveExtras).toHaveBeenCalledWith('event-1', { extras: [] }, BY);
	});

	it('by POST /api/events', async () => {
		const { POST } = await import('../../../src/routes/api/events/+server');

		await POST({ locals, request: request('{"titleFr":"Table"}') } as never);

		expect(services.createEvent).toHaveBeenCalledWith({ titleFr: 'Table' }, BY);
	});

	it('by PUT /api/events/[id]', async () => {
		const { PUT } = await import('../../../src/routes/api/events/[id]/+server');

		await PUT({ locals, params: { id: 'event-1' }, request: request('{"titleFr":"Table"}') } as never);

		expect(services.updateEvent).toHaveBeenCalledWith('event-1', { titleFr: 'Table' }, BY);
	});
});
