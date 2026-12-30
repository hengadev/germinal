// @vitest-environment node
/**
 * Issue 027 — the five Guest SMS (ticket confirmation, event reminder,
 * ticket reminder, cancellation, refund) are written in the Reservation's
 * language: French for `fr`, English for `en` and for an unknown language
 * (null). Each says who is writing, first of all, and gives the day and the
 * time in full. The Waitlist keeps no language: its message is in both.
 * Twilio is not configured in tests, so sendSMS logs the message instead: we
 * capture it via the mocked logger.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/server/env', () => ({
	env: { PUBLIC_URL: 'http://localhost:5173', CONTACT_EMAIL: 'contact@example.com' },
}));

vi.mock('../../../src/lib/server/logger', () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import {
	sendTicketConfirmationSMS,
	sendEventReminderSMS,
	sendTicketReminderSMS,
	sendCancellationSMS,
	sendRefundSMS,
	sendWaitlistNotificationSMS,
} from '../../../src/lib/server/services/sms';
import { logger } from '../../../src/lib/server/logger';

const startTime = new Date('2099-06-01T19:00:00Z');
const timeZone = 'UTC';
// The Event's French title differs so the choice is visible in the message.
const event = { titleEn: 'The Big Night', titleFr: 'La Grande Nuit' };

/** The message sendSMS would have sent (Twilio is not configured in tests). */
function sentMessage(): string {
	const calls = vi.mocked(logger.info).mock.calls as unknown as [{ message?: string }][];
	const messages = calls.flatMap(([details]) => details?.message ?? []);
	expect(messages).toHaveLength(1);
	vi.clearAllMocks();
	return messages[0];
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe('sendTicketConfirmationSMS', () => {
	const base = {
		phone: '+15551234567',
		guestName: 'Alice Martin',
		event,
		sessionStartTime: startTime,
		timeZone,
		accessToken: 'tok',
	};

	it('is French for a fr Reservation', async () => {
		await sendTicketConfirmationSMS({ ...base, locale: 'fr' });
		expect(sentMessage()).toBe(`Germinal : bonjour Alice Martin, votre réservation est confirmée.

La Grande Nuit
lundi 1 juin à 19:00

Votre billet, à présenter à l'entrée : http://localhost:5173/tickets/tok`);
	});

	it('is English for en and for null', async () => {
		for (const locale of ['en', null] as const) {
			await sendTicketConfirmationSMS({ ...base, locale });
			expect(sentMessage()).toBe(`Germinal: hello Alice Martin, your booking is confirmed.

The Big Night
Monday 1 June at 19:00

Your ticket, to show at the entrance: http://localhost:5173/tickets/tok`);
		}
	});

	it("gives the time on the Event's clock, not the server's", async () => {
		await sendTicketConfirmationSMS({ ...base, timeZone: 'Asia/Tokyo', locale: 'fr' });
		expect(sentMessage()).toContain('mardi 2 juin à 04:00');
	});
});

describe('sendEventReminderSMS', () => {
	const base = {
		phone: '+15551234567',
		guestName: 'Alice Martin',
		event,
		sessionStartTime: startTime,
		timeZone,
		accessToken: 'tok',
		daysUntil: 1,
	};

	it('is French for a fr Reservation', async () => {
		await sendEventReminderSMS({ ...base, locale: 'fr' });
		expect(sentMessage()).toBe(`Germinal : bonjour Alice Martin, nous vous attendons demain.

La Grande Nuit
lundi 1 juin à 19:00

Votre billet : http://localhost:5173/tickets/tok`);

		await sendEventReminderSMS({ ...base, daysUntil: 7, locale: 'fr' });
		expect(sentMessage()).toContain('nous vous attendons dans 7 jours.');
	});

	it('is English for en and for null', async () => {
		await sendEventReminderSMS({ ...base, locale: 'en' });
		expect(sentMessage()).toContain('we look forward to seeing you tomorrow.');

		await sendEventReminderSMS({ ...base, daysUntil: 3, locale: null });
		expect(sentMessage()).toBe(`Germinal: hello Alice Martin, we look forward to seeing you in 3 days.

The Big Night
Monday 1 June at 19:00

Your ticket: http://localhost:5173/tickets/tok`);
	});
});

describe('sendTicketReminderSMS', () => {
	const base = {
		phone: '+15551234567',
		name: 'Alice Martin',
		event,
		eventTime: startTime,
		timeZone,
	};

	it('is French for a fr Reservation', async () => {
		await sendTicketReminderSMS({ ...base, locale: 'fr' });
		expect(sentMessage()).toBe(`Germinal : bonjour Alice Martin, un rappel de votre réservation.

La Grande Nuit
lundi 1 juin à 19:00

Votre billet vient de repartir par email.`);
	});

	it('is English for en and for null', async () => {
		for (const locale of ['en', null] as const) {
			await sendTicketReminderSMS({ ...base, locale });
			expect(sentMessage()).toBe(`Germinal: hello Alice Martin, a reminder of your booking.

The Big Night
Monday 1 June at 19:00

We have just sent your ticket again by email.`);
		}
	});

	it('brings the ticket itself to a Guest without an email', async () => {
		await sendTicketReminderSMS({ ...base, accessToken: 'tok', locale: 'fr' });
		expect(sentMessage()).toMatch(/19:00\n\nVotre billet : http:\/\/localhost:5173\/tickets\/tok$/);

		await sendTicketReminderSMS({ ...base, accessToken: 'tok', locale: 'en' });
		expect(sentMessage()).toMatch(/19:00\n\nYour ticket: http:\/\/localhost:5173\/tickets\/tok$/);
	});
});

describe('sendCancellationSMS', () => {
	const base = {
		phone: '+15551234567',
		name: 'Alice Martin',
		event,
		sessionStartTime: startTime,
		timeZone,
	};

	it('is French for a fr Reservation', async () => {
		await sendCancellationSMS({ ...base, locale: 'fr' });
		expect(sentMessage()).toBe(`Germinal : bonjour Alice Martin, votre réservation est annulée.

La Grande Nuit
lundi 1 juin à 19:00

Une question ? contact@example.com`);
	});

	it('is English for en and for null', async () => {
		for (const locale of ['en', null] as const) {
			await sendCancellationSMS({ ...base, locale });
			expect(sentMessage()).toBe(`Germinal: hello Alice Martin, your booking is cancelled.

The Big Night
Monday 1 June at 19:00

A question? contact@example.com`);
		}
	});
});

describe('sendRefundSMS', () => {
	const base = {
		phone: '+15551234567',
		name: 'Alice Martin',
		event,
		amount: 5000,
		currency: 'EUR',
	};

	it('is French for a fr Reservation', async () => {
		await sendRefundSMS({ ...base, locale: 'fr' });
		expect(sentMessage()).toBe(`Germinal : bonjour Alice Martin, votre réservation a été annulée et 50,00 € a été remboursé.

La Grande Nuit

Comptez 5 à 10 jours ouvrables pour le voir sur votre relevé.`);
	});

	it('is English for en and for null', async () => {
		for (const locale of ['en', null] as const) {
			await sendRefundSMS({ ...base, locale });
			expect(sentMessage()).toBe(`Germinal: hello Alice Martin, your reservation has been cancelled and €50.00 has been refunded.

The Big Night

It may take 5-10 business days to appear on your statement.`);
		}
	});

	it('says that the money is back on the gift card, and announces a statement for the rest only', async () => {
		const plain = () => sentMessage().replace(/\s/g, ' ');
		await sendRefundSMS({ ...base, locale: 'fr', giftCardAmount: 5000 });
		const fr = plain();
		expect(fr).toContain('50,00 € sont de nouveau disponibles sur votre carte cadeau.');
		expect(fr).not.toContain('relevé');
		await sendRefundSMS({ ...base, locale: 'en', giftCardAmount: 5000 });
		const en = plain();
		expect(en).toContain('€50.00 is available again on your gift card.');
		expect(en).not.toContain('statement');
		await sendRefundSMS({ ...base, locale: 'fr', giftCardAmount: 2000 });
		expect(plain()).toContain('20,00 € sont de nouveau disponibles sur votre carte cadeau. Comptez 5 à 10 jours ouvrés pour voir les 30,00 € restants');
	});

	it('says that a Reservation that stands is still valid, never that it was cancelled', async () => {
		await sendRefundSMS({ ...base, locale: 'fr', reservationState: 'valid' });
		const message = sentMessage();
		expect(message).toContain('nous vous avons remboursé 50,00 €. Votre réservation reste valable.');
		expect(message).not.toContain('annulée');
	});

	it('says only what was refunded when the Reservation is left unmentioned', async () => {
		await sendRefundSMS({ ...base, locale: 'en', reservationState: 'unmentioned' });
		const message = sentMessage();
		expect(message).toContain('we have refunded €50.00.');
		expect(message).not.toMatch(/cancelled|still valid/);
	});
});

describe('sendWaitlistNotificationSMS', () => {
	it('is in both languages, says that nothing is kept, and leads to the Event', async () => {
		await sendWaitlistNotificationSMS({
			phone: '+15551234567',
			name: 'Alice Martin',
			event: { id: 'e1', ...event },
			sessionStartTime: startTime,
			timeZone,
			kind: 'dinner',
			free: 1,
		});
		expect(sentMessage()).toBe(`Germinal : bonjour Alice Martin. Une place s'est libérée. Elle est au premier qui réserve.
A place is free. First to book gets it.

La Grande Nuit
Diner, lundi 1 juin à 19:00

http://localhost:5173/events/e1`);
	});
});

describe('French title fallback (as in the emails, issue 026)', () => {
	it('falls back to the English title when the French one is missing', async () => {
		await sendCancellationSMS({
			phone: '+15551234567',
			name: 'Alice Martin',
			event: { titleEn: 'The Big Night', titleFr: null },
			sessionStartTime: startTime,
			timeZone,
			locale: 'fr',
		});
		expect(sentMessage()).toContain('\n\nThe Big Night\nlundi 1 juin');
	});
});
