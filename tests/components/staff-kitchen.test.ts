import { render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NotesCuisine from '../../src/lib/components/staff/arrivees/NotesCuisine.svelte';
import ScanResult from '../../src/lib/components/staff/scanner/ScanResult.svelte';
import WithToasts from './WithToasts.svelte';

const extra = (nameFr: string, quantity: number) => ({ nameFr, nameEn: nameFr, unitPrice: 1800, unit: 'per_person' as const, quantity });
const seating = (id: string, startTime: string, extras: ReturnType<typeof extra>[]) => ({
	id,
	serviceId: 'dinner',
	serviceKind: 'dinner' as const,
	startTime,
	titleFr: null,
	extras,
	// As the kitchen receives them: no number of a Reservation.
	parties: [{ guestName: 'Yasmine Ould', quantity: 4, dietaryRequirements: '' }],
});

describe('the kitchen’s page', () => {
	it('says how many of each Extra to prepare at each hour, in the order received, and no name with them', () => {
		render(NotesCuisine, {
			list: {
				day: '2099-01-22',
				seatings: [
					seating('s1', '2099-01-22T18:00:00Z', [extra('Accord mets et vins', 4), extra('Gâteau', 1)]),
					seating('s2', '2099-01-22T20:15:00Z', []),
				],
			} as never,
			timeZone: 'Europe/Paris',
		});
		const [first, second] = screen.getAllByRole('region');
		const lines = [...first.querySelectorAll('li')].map((line) => line.textContent!.replace(/\s+/g, ' ').trim());
		expect(lines).toEqual(['Accord mets et vins · par personne × 4', 'Gâteau · par personne × 1']);
		expect(second.querySelector('li')).toBeNull();
		expect(screen.queryByText('Yasmine Ould')).toBeNull();
	});
});

describe('the sheet of a scan', () => {
	// Without animations, which the browser of the tests does not have.
	beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
	const draw = (diet: object) =>
		render(WithToasts, {
			component: ScanResult as never,
			eventId: 'e1',
			party: { id: 'r1', guestName: 'Yasmine Ould', quantity: 1, arrived: 0, balance: null, isComp: false, dietaryRequirements: null, ...diet },
			onDone() {},
			onDismiss() {},
		});

	it('says that a diet was declared', () => {
		draw({ dietaryDeclared: true });
		expect(screen.getByText('Régime déclaré')).toBeInTheDocument();
	});

	it('shows the diet without the mark to who may read it', () => {
		draw({ dietaryRequirements: 'Halal' });
		expect(screen.getByText('Halal', { exact: false })).toBeInTheDocument();
		expect(screen.queryByText('Régime déclaré')).toBeNull();
	});

	it('has no mark without a diet, nor from an older copy of the Day', () => {
		draw({});
		expect(screen.queryByText(/Régime/)).toBeNull();
	});
});
