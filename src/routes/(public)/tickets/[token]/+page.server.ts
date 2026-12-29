import { getReservationByToken } from '#lib/server/services/reservations.ts';
import { error } from '@sveltejs/kit';
import QRCode from 'qrcode';
import { seatingTitlesWithFallback } from '#lib/utils/seating-title.ts';
import { refundPolicyOf } from '#lib/utils/refund-policy.ts';
import { loadReservationExtras } from '#lib/server/services/event-extras.ts';
import { balanceToCollect, paidOnSite } from '#lib/utils/balance-due.ts';

export const load = async ({ params }) => {	const reservation = await getReservationByToken(params.token);

	if (!reservation) {
		throw error(404, 'Ticket not found');
	}

	// Generate QR code as data URL
	const qrCodeUrl = await QRCode.toDataURL(
		`${process.env.PUBLIC_URL || 'http://localhost:5173'}/tickets/${params.token}`,
		{
			width: 300,
			margin: 2,
			color: {
				dark: '#1a1a1a',
				light: '#ffffff'
			}
		}
	);

	return {
		reservation: {
			id: reservation.id,
			// The Extras chosen at booking (issue 068).
			extras: (await loadReservationExtras(reservation.id)).map((extra) => ({
				nameFr: extra.nameFr,
				nameEn: extra.nameEn,
				unitPrice: extra.unitPrice,
				unit: extra.unit,
				quantity: extra.quantity
			})),
			guestName: reservation.guestName,
			guestEmail: reservation.guestEmail,
			quantity: reservation.quantity,
			totalAmount: reservation.totalAmount,
			// Issue 023: the Deposit paid online and the Balance due at the venue.
			depositAmount: reservation.depositAmount,
			// Issue 065: the share of the Deposit a gift card paid.
			giftCardAmount: reservation.giftCardAmount,
			balanceAmount: reservation.balanceAmount,
			// The page is open to whoever has the link: the two amounts only,
			// nothing about who took the money, nor when.
			paidOnSite: paidOnSite(reservation),
			balanceToCollect: balanceToCollect(reservation),
			currency: reservation.currency,
			status: reservation.status,
			confirmedAt: reservation.confirmedAt?.toISOString(),
			createdAt: reservation.createdAt.toISOString(),
			accessToken: params.token,
			session: {
				...seatingTitlesWithFallback(reservation.eventSession, { timeZone: reservation.eventSession.event.timeZone }),
				startTime: reservation.eventSession.startTime.toISOString(),
				endTime: reservation.eventSession.endTime.toISOString(),
				event: reservation.eventSession.event
			},
			// The Event's Refund Policy (issue 027), in plain words on the Ticket.
			refundPolicy: refundPolicyOf(reservation.eventSession.event),
			payment: reservation.payment ? {
				status: reservation.payment.status,
				receiptUrl: reservation.payment.receiptUrl
			} : null
		},
		qrCode: qrCodeUrl
	};
};
