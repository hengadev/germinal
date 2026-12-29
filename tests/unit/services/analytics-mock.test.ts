// @vitest-environment node
/** Analytiques without a database: the mock payments go through the same rule as the real ones. */
import { describe, expect, it, vi } from 'vitest';
import { getAnalytics } from '../../../src/lib/server/services/analytics';

vi.mock('../../../src/lib/server/env', () => ({ env: { USE_MOCK_DATA: true } }));
vi.mock('../../../src/lib/server/db', () => ({ db: {} }));

describe('Analytiques on the mock data', () => {
	it('takes off once what was given back, and keeps the currency of the payments', async () => {
		const { metrics, eventRevenue } = await getAnalytics('all');
		// 13 payments kept, 4 155,00 in all; one of 255,00 given back in full, two under way.
		// The two that failed have no Reservation, which a real one always has: left out.
		expect(metrics.totalRevenue).toEqual([{ currency: 'USD', amount: 415500 }]);
		expect(metrics).toMatchObject({ successfulPayments: 13, refundedPayments: 1, totalPayments: 16 });
		expect(eventRevenue.reduce((sum, event) => sum + event.revenue, 0)).toBe(415500);
	});
});
