/** The Admin app while the public site is closed: said on every page, from the next one on. */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../src/routes/(admin)/+layout.svelte';
import Visitors from '../../src/routes/maintenance/+page.svelte';
import { page } from './app-state-changing.svelte.ts';
import InLayout from './InLayout.svelte';

vi.mock('$app/state', () => import('./app-state-changing.svelte.ts'));

const ADMIN = {
	user: { id: 'a1', email: 'ada@example.com', role: 'admin', createdAt: new Date() },
	staffPortalUrl: 'https://staff.example.com',
	moneyAlertsTotal: 0,
	newDemandesCount: 0,
};
const draw = (siteClosed: { forced: boolean } | null) => render(InLayout, { layout: AdminLayout as never, data: { ...ADMIN, siteClosed } });
const SAID = 'Le site est fermé au public';
const open = async (path: string) => {
	page.url = new URL(path, 'http://localhost');
	await tick();
};

beforeEach(() => {
	page.url = new URL('http://localhost/admin');
	vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('the closed site, said in the Admin app', () => {
	it('is in the side menu and under the header of a phone, with « Rouvrir » to the setting', () => {
		draw({ forced: false });
		expect(screen.getAllByText(SAID)).toHaveLength(2);
		expect(within(screen.getByRole('complementary')).getByText(SAID)).toBeInTheDocument();
		const links = screen.getAllByRole('link', { name: 'Rouvrir' });
		expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin/settings#maintenance', '/admin/settings#maintenance']);
	});

	it('stays in the menu reduced to its icons', async () => {
		draw({ forced: false });
		await fireEvent.click(screen.getByRole('button', { name: 'Réduire la barre latérale' }));
		expect(within(screen.getByRole('complementary')).getByRole('link', { name: `${SAID}. Rouvrir` })).toBeInTheDocument();
	});

	it('has no « Rouvrir » when the server’s settings keep it closed', () => {
		draw({ forced: true });
		expect(screen.getAllByText(SAID)).toHaveLength(2);
		expect(screen.queryByRole('link', { name: 'Rouvrir' })).not.toBeInTheDocument();
	});

	it('is not said while the site is open', () => {
		draw(null);
		expect(screen.queryByText(SAID)).not.toBeInTheDocument();
	});

	it('comes and goes with the next page, and moves nothing on the one that is open', async () => {
		const { rerender } = draw(null);
		await rerender({ data: { ...ADMIN, siteClosed: { forced: false } } });
		await open('/admin?q=a');
		expect(screen.queryByText(SAID)).not.toBeInTheDocument();
		await open('/admin/reservations');
		expect(screen.getAllByText(SAID)).toHaveLength(2);
		await rerender({ data: { ...ADMIN, siteClosed: null } });
		expect(screen.getAllByText(SAID)).toHaveLength(2);
		await open('/admin/events');
		expect(screen.queryByText(SAID)).not.toBeInTheDocument();
	});
});

describe('the page of the visitors', () => {
	it.each([
		['fr' as const, 'Une expérience se prépare — Printemps 2027', /Vous avez une réservation \? Votre billet s’ouvre toujours\.\s*Une question :/],
		['en' as const, 'An experience is being prepared — Spring 2027', /Already booked\? Your ticket still opens\.\s*Any questions:/],
	])('is written in the visitor’s language: %s', (lang, coming, booked) => {
		vi.useFakeTimers({ now: new Date('2026-12-29T12:00:00Z') });
		render(Visitors, { data: { lang, contactEmail: 'contact@example.com', csrfToken: '' } });
		vi.useRealTimers();
		expect(screen.getByText(coming)).toBeInTheDocument();
		expect(screen.getByText(booked, { exact: false })).toBeInTheDocument();
		expect(screen.getByRole('link', { name: 'contact@example.com' })).toHaveAttribute('href', 'mailto:contact@example.com');
	});
});
