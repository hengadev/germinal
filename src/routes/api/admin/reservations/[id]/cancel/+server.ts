import { logger } from '#lib/server/logger.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { cancelReservationWithRefund } from '#lib/server/services/reservations.ts';
import { recordAuditLog } from '#lib/server/services/audit-log.ts';
import { isAppError } from '#lib/server/errors.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	requireAdmin(event.locals);

	try {
		const result = await cancelReservationWithRefund(event.params.id, event.locals.user!.id);
		const missing = result.refund?.missing ?? null;
		await recordAuditLog({
			adminId: event.locals.user!.id,
			action: 'reservation.cancel',
			entityType: 'reservation',
			entityId: event.params.id,
			metadata: {
				cancelledBy: 'germinal',
				appliedAmount: result.refund?.amount ?? 0,
				...(missing ? { missing: missing.amount } : {}),
			},
		});

		return Response.json({
			success: true,
			message: missing
				? 'Reservation cancelled, but Stripe did not refund everything: see À traiter'
				: 'Reservation cancelled and refunded successfully',
			refund: result.refund,
		});
	} catch (error) {
		logger.error({ err: error }, 'Failed to cancel reservation');

		if (error instanceof Error) {
			if (error.message === 'Reservation not found') {
				return Response.json({ error: 'Reservation not found' }, { status: 404 });
			}

			if (error.message === 'Only confirmed reservations can be cancelled') {
				return Response.json({ error: 'This reservation cannot be cancelled' }, { status: 400 });
			}
		}

		return Response.json({ error: isAppError(error) ? error.message : 'Failed to cancel reservation' }, { status: 500 });
	}
};
