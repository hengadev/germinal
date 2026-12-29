import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CloseBookings from '../../src/lib/components/staff/event-menu/CloseBookings.svelte';
import {
	closeCloseBookingsForm,
	openCloseBookingsForm
} from '../../src/lib/components/staff/event-menu/close-bookings-form.svelte.ts';
import { page } from './app-state.ts';
import WithToaster from './WithToaster.svelte';

const seating = (id: string, serviceId: 'lunch' | 'dinner', start: string, end: string, closed = false) => ({
	id,
	dayDate: '2026-12-25',
	serviceId,
	serviceKind: serviceId,
	startTime: `2026-12-25T${start}:00Z`,
	endTime: `2026-12-25T${end}:00Z`,
	closed
});

// 12 h 00 (over), 19 h 00 and 21 h 15 in Paris.
const lunch = seating('l1', 'lunch', '11:00', '13:00');
const first = seating('d1', 'dinner', '18:00', '20:00');
const second = seating('d2', 'dinner', '20:15', '22:00');

const fetched = vi.fn<typeof fetch>();
/** The forms sent: the action, and what it was given. */
const sent = () =>
	fetched.mock.calls
		.filter(([url]) => String(url).includes('?/'))
		.map(([url, init]) => ({ url: String(url), data: [...(init!.body as FormData).entries()] }));

const answer = (data: object) => new Response(JSON.stringify({ type: 'success', status: 200, data }));
const closedAt = '2026-12-25T15:00:00.000Z';

function open(seatings = [lunch, first, second], shown: { serviceId: string } | null = { serviceId: 'dinner' }) {
	render(WithToaster, { component: CloseBookings, seatings, timeZone: 'Europe/Paris', isAdmin: false, shown });
	flushSync(openCloseBookingsForm);
}

const button = () => screen.getByRole('button', { name: /^Fermer (le|aux)/ });
/** As it is read: the hours are held together by non-breaking spaces. */
const read = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

const phoneZone = process.env.TZ;

describe('« Fermer aux réservations »', () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: new Date('2026-12-25T15:00:00Z'), toFake: ['Date'] });
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		// The sheet and the toasts fly in and out, which the browser of the tests cannot.
		Element.prototype.animate = vi.fn(
			() =>
				({
					cancel() {},
					set onfinish(done: () => void) {
						queueMicrotask(done);
					}
				}) as never
		);
		fetched.mockReset();
		fetched.mockImplementation(async (url) =>
			String(url).includes('closeBookings')
				? answer({ bookingsClosed: true, closed: ['d1', 'd2'], closedAt })
				: answer({ reopened: ['d1', 'd2'] })
		);
		vi.stubGlobal('fetch', fetched);
		page.params = { id: 'e1' };
	});
	afterEach(() => {
		flushSync(closeCloseBookingsForm);
		process.env.TZ = phoneZone;
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it.each(['Europe/Paris', 'Europe/London'])(
		'opens on the meal on screen and names what it closes, on a phone set to %s',
		(zone) => {
			process.env.TZ = zone;
			open();
			expect(read(button())).toBe('Fermer le dîner (19 h 00 et 21 h 15)');
		}
	);

	it('opens on the meal on screen even when it is not the next one', () => {
		open([seating('l2', 'lunch', '16:00', '17:00'), first], { serviceId: 'dinner' });
		expect(read(button())).toBe('Fermer le dîner (19 h 00)');
	});

	it('opens on the next meal that has not started when none is on screen', () => {
		open([lunch, first, second], null);
		expect(read(button())).toBe('Fermer le dîner (19 h 00 et 21 h 15)');
	});

	it('leaves out what is already closed or over', () => {
		open([lunch, { ...first, closed: true }, second]);
		expect(read(button())).toBe('Fermer le dîner (21 h 15)');
	});

	it('has nothing to close in a meal that is over', async () => {
		open();
		await fireEvent.click(screen.getByRole('button', { name: 'Déjeuner' }));
		expect(read(button())).toBe('Fermer le déjeuner');
		expect(button()).toBeDisabled();
	});

	it('says which meal it closed, and « Rouvrir » reopens what this tap closed only', async () => {
		open([lunch, first, second, seating('d0', 'dinner', '17:00', '19:00', true)]);
		await fireEvent.click(button());

		await waitFor(() => screen.getByText('Dîner du 25 décembre fermé aux réservations'));
		expect(sent()[0].data).toEqual([
			['seatingId', 'd1'],
			['seatingId', 'd2']
		]);
		// The sheet leaves: the other « Rouvrir » are in it.
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await fireEvent.click(screen.getByRole('button', { name: 'Rouvrir' }));

		await waitFor(() => screen.getByText('Réservations rouvertes'));
		expect(sent()[1]).toEqual({
			url: '/staff/events/e1?/reopenBookings',
			data: [
				['seatingId', 'd1'],
				['seatingId', 'd2'],
				['closedAt', closedAt]
			]
		});
	});

	it('does not let a dinner closed in part be read as closed', async () => {
		fetched.mockImplementation(async () => answer({ closed: ['d2'], closedAt }));
		open();
		await fireEvent.click(screen.getByRole('checkbox', { name: /Tout le service/ }));
		await fireEvent.click(screen.getByRole('checkbox', { name: /^21\sh\s15$/ }));
		expect(read(button())).toBe('Fermer le dîner (21 h 15)');
		await fireEvent.click(button());

		await waitFor(() =>
			expect(read(document.body)).toContain('Dîner du 25 décembre : fermé aux réservations à 21 h 15')
		);
	});

	it('offers no « Rouvrir » for what a colleague had closed meanwhile', async () => {
		fetched.mockImplementation(async () => answer({ closed: [], closedAt }));
		open();
		await fireEvent.click(button());

		await waitFor(() => screen.getByText('C’était déjà fait.'));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(screen.queryByRole('button', { name: 'Rouvrir' })).toBeNull();
	});
});
