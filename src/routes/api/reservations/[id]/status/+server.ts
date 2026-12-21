import { getReservationById } from '#lib/server/services/reservations.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const reservation = await getReservationById(params.id);

		return Response.json({
			id: reservation.id,
			status: reservation.status,
			expiresAt: reservation.expiresAt,
			confirmedAt: reservation.confirmedAt,
		});
	} catch (error) {
		if (error instanceof Error && error.message === 'Reservation not found') {
			return Response.json({ error: 'Reservation not found' }, { status: 404 });
		}
		throw error;
	}
};
