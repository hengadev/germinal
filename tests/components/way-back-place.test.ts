/**
 * A Back gives the page the place where it was left, on a phone, where `<main>` scrolls.
 */
import { render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../src/routes/(admin)/+layout.svelte';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import { newPhone } from '../fixtures/phone-storage.ts';
import { arriveAt, snapshots } from './app-navigation.ts';
import { page } from './app-state.ts';
import InLayout from './InLayout.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => {} }));

const ADMIN = {
	user: { id: 'a1', email: 'livio@example.com', role: 'admin', createdAt: new Date() },
	staffPortalUrl: 'https://staff.example.com', moneyAlertsTotal: 0, newDemandesCount: 0,
};
const STAFF = {
	user: { id: 's1', email: 'camille@example.com', role: 'staff', firstName: 'Camille' },
	scanTargets: [], doorDays: [], headerActions: { invite: [], closeBookings: [], walkIn: [] },
};
const main = () => screen.getByRole('main');

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
	newPhone();
});
afterEach(() => {
	history.replaceState(null, '', '/');
	page.url = new URL('http://localhost/');
	vi.unstubAllGlobals();
});

describe('the Admin', () => {
	const draw = () => {
		history.replaceState(null, '', '/admin/reservations');
		render(InLayout, { layout: AdminLayout, data: ADMIN });
		return snapshots.get('admin-main-place')!;
	};

	it('keeps the height of the page left, and gives it back', () => {
		const place = draw();
		main().scrollTop = 600;
		const kept = place.capture();
		arriveAt('/admin/reservations/r1');
		expect(main().scrollTop).toBe(0);
		place.restore(kept);
		expect(main().scrollTop).toBe(600);
	});

	it.each([
		['a Back', { type: 'popstate' }],
		['a filter of the list', { type: 'goto' }],
		['a search written in the address', { type: 'goto', shallow: true }],
	])('does not go back to the top for %s', (_, how) => {
		draw();
		main().scrollTop = 600;
		arriveAt('/admin/reservations?status=cancelled', how);
		expect(main().scrollTop).toBe(600);
	});

	it('opens the next page of a list at its top', () => {
		draw();
		main().scrollTop = 600;
		arriveAt('/admin/reservations?page=2');
		expect(main().scrollTop).toBe(0);
	});
});

describe('the Staff app', () => {
	const draw = (path: string) => {
		history.replaceState(null, '', path);
		page.url = new URL(path, location.href);
		render(InLayout, { layout: StaffLayout, data: STAFF });
		return snapshots.get('staff-main-place')!;
	};

	it('gives the place of its pages back', () => {
		const place = draw('/staff/taches');
		main().scrollTop = 400;
		const kept = place.capture();
		main().scrollTop = 0;
		place.restore(kept);
		expect(main().scrollTop).toBe(400);
	});

	it('leaves the page of an Event to its own places', () => {
		const place = draw('/staff/events/e1');
		main().scrollTop = 400;
		expect(place.capture()).toBeNull();
		place.restore(null);
		expect(main().scrollTop).toBe(400);
	});
});
