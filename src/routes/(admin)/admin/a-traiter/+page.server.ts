import type { PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { moneyAlerts } from '#lib/server/services/money-alerts.ts';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const alerts = await moneyAlerts();
	return {
		alerts: alerts.map((alert) => ({ ...alert, seatingStart: alert.seatingStart.toISOString() }))
	};
};
