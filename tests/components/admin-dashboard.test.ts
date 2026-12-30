import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import DashboardPage from '../../src/routes/(admin)/admin/+page.svelte';

const stats = {
	bookedThisWeek: [],
	paidOnlineThisWeek: [],
	ticketsThisWeek: 0,
	upcomingSessionsCount: 1,
	pendingReservationsCount: 0
};

const booking = {
	id: 'res-1',
	guestName: 'Ada Lovelace',
	eventTitle: 'Dîner de printemps',
	sessionTitle: '',
	quantity: 2,
	totalAmount: 4000,
	currency: 'EUR',
	confirmedAt: new Date().toISOString()
};

const seating: { id: string; eventId: string; eventTitle: string; sessionTitle: string; titled: boolean; startTime: string; timeZone: string; totalCapacity: number | null; reservedSeats: number; priceAmount: number | null; currency: string } = {
	id: 'ses-1',
	eventId: 'evt-9',
	eventTitle: 'Dîner de printemps',
	sessionTitle: 'mercredi 10 juin 2099, 19h00',
	titled: false,
	startTime: '2099-06-10T17:00:00.000Z',
	timeZone: 'Europe/Paris',
	totalCapacity: 16,
	reservedSeats: 3,
	priceAmount: null,
	currency: 'EUR'
};

function renderDashboard(newDemandes: number, upcomingSessions = [seating], moneyAlerts: unknown = null) {
	return render(DashboardPage, {
		props: {
			data: { stats, recentBookings: [booking], upcomingSessions, moneyAlerts, newDemandes }
		} as never
	});
}

describe('admin dashboard lists', () => {
	it('links each recent booking row to its reservation', () => {
		renderDashboard(0);
		const link = screen.getByText('Ada Lovelace').closest('a');
		expect(link?.getAttribute('href')).toBe('/admin/reservations/res-1');
	});

	it('links each upcoming seating to the reservations of its event', () => {
		renderDashboard(0);
		const link = screen.getByText('Dîner de printemps', { selector: '.font-medium' }).closest('a');
		expect(link?.getAttribute('href')).toBe('/admin/events/evt-9#reservations');
	});

	it('shows an untitled seating as its short date once, then the places out of the limit', () => {
		renderDashboard(0);
		expect(screen.getByText('3 / 16 places')).toBeTruthy();
		expect(screen.queryByText(/mercredi 10 juin/)).toBeNull();
	});

	it('shows a seating without a limit as its people', () => {
		renderDashboard(0, [{ ...seating, totalCapacity: null, reservedSeats: 3 }]);
		expect(screen.getByText('3 personnes')).toBeTruthy();
	});
});

describe('admin dashboard new requests', () => {
	it('shows nothing at zero', () => {
		renderDashboard(0);
		expect(screen.queryByText(/nouvelle? demandes?/)).toBeNull();
	});

	it('says one new request, linked to the new filter', () => {
		renderDashboard(1);
		const link = screen.getByText('1 nouvelle demande').closest('a');
		expect(link?.getAttribute('href')).toBe('/admin/demandes?status=new');
	});

	it('says two new requests', () => {
		renderDashboard(2);
		expect(screen.getByText('2 nouvelles demandes')).toBeTruthy();
	});
});
