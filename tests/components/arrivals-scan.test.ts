/**
 * The button that scans, on a phone: beside the search of the arrivals for as long as their
 * list is on screen, where the round one of the bar would lie over the « Entrer » of a line.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Arrivees from '../../src/lib/components/staff/arrivees/Arrivees.svelte';
import BottomBar from '../../src/lib/components/staff/nav/BottomBar.svelte';
import { closeScanOverlay, scanOverlay } from '../../src/lib/components/staff/scanner/scan-overlay.svelte.ts';
import { page } from './app-state.ts';

const underWay = [{ eventId: 'e1', title: 'Table d’hiver' }];
const scans = () => screen.queryAllByRole('button', { name: 'Scanner un billet' });
const list = () =>
	render(Arrivees, { list: { day: '2026-12-26', seatings: [] }, fields: { guestList: true, dietary: false, contact: false }, timeZone: 'Europe/Paris' } as never);

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(() => {
	cleanup();
	closeScanOverlay();
	page.data = {};
	vi.unstubAllGlobals();
});

describe('the button that scans, with the list of the arrivals', () => {
	it('is beside the search, alone, and back on the bar once the list is left', async () => {
		page.data = { scanTargets: underWay };
		render(BottomBar, { scanTargets: underWay });
		expect(scans()).toHaveLength(1);

		const arrivals = list();
		await vi.waitFor(() => expect(scans()).toHaveLength(1));
		expect(scans()[0].closest('[data-bar]')).not.toBeNull();
		await fireEvent.click(scans()[0]);
		expect(scanOverlay.eventId).toBe('e1');

		arrivals.unmount();
		await vi.waitFor(() => expect(scans()).toHaveLength(1));
		expect(scans()[0].closest('[data-bar]')).toBeNull();
	});

	it('is nowhere when no Event can be scanned', () => {
		render(BottomBar, { scanTargets: [] });
		list();
		expect(scans()).toEqual([]);
	});
});
