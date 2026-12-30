/**
 * Correcting who the Guest of a Reservation is: name, email, phone and Dietary Requirements. Only
 * what the Admin changed from what their page showed is written, so that a second Admin never puts
 * back old values. The Dietary Requirements are health data: they never reach the Journal, a log
 * or an error.
 */
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { guestNotes, reservations } from '../db/schema';
import { logger } from '#lib/server/logger.ts';
import { ANONYMISED_EMAIL } from '../jobs/purge-personal-data';
import { recordAuditLog } from './audit-log';
import { isTwilioEnabled } from './sms';
import { ticketMobile } from './ticket-ways';
import { DIETARY_REQUIREMENTS_MAX_LENGTH, needsDietaryConsent } from '#lib/utils/dietary-requirements.ts';
import { normaliseEmail } from '#lib/utils/guest-email.ts';
import { joinName, NAME_PART_MAX_LENGTH, nameOf } from '#lib/utils/person-name.ts';
import { phoneProblem } from '#lib/utils/phone.ts';

export interface GuestDetailsFields {
	firstName: string;
	lastName: string;
	email: string;
	phone: string;
	dietary: string;
}

export type GuestDetailsKind = 'name' | 'email' | 'phone' | 'allergy';

export type CorrectGuestDetailsResult =
	| { ok: true; changed: GuestDetailsKind[]; email: string | null }
	| { ok: false; field?: string; error: string };

const clean = (fields: GuestDetailsFields): GuestDetailsFields => ({
	firstName: fields.firstName.trim(),
	lastName: fields.lastName.trim(),
	email: normaliseEmail(fields.email) ?? '',
	phone: fields.phone.trim(),
	// A textarea has its own ends of line.
	dietary: fields.dietary.replace(/\r\n/g, '\n').trim(),
});

const refused = (field: string, error: string) => ({ ok: false as const, field, error });

/** The one sentence for a Guest that no Ticket could reach, as the invitation says it. */
export const unreachableFr = (textsOn: boolean) =>
	`Il faut un email${textsOn ? ' ou un mobile' : ''} valide pour envoyer le billet.`;

export async function correctGuestDetails(input: {
	reservationId: string;
	actorId: string;
	/** What the Admin's page showed when they typed. */
	shown: GuestDetailsFields;
	typed: GuestDetailsFields;
	consent: boolean;
}): Promise<CorrectGuestDetailsResult> {
	const shown = clean(input.shown);
	const typed = clean(input.typed);

	if (needsDietaryConsent(typed.dietary, input.consent)) {
		return refused('dietaryConsent', 'Cochez la case pour enregistrer cette information.');
	}

	let result: CorrectGuestDetailsResult;
	try {
		result = await write(input.reservationId, shown, typed);
	} catch (error) {
		// Never the error itself: the query and the row it names hold what was typed.
		const code = (error as { cause?: { code?: string } }).cause?.code;
		logger.error({ reservationId: input.reservationId, code }, 'Correcting the details of a Reservation failed');
		return { ok: false, error: 'L’opération n’a pas abouti. Votre texte est toujours là : réessayez.' };
	}

	if (result.ok && result.changed.length > 0) {
		await recordAuditLog({
			adminId: input.actorId,
			action: 'reservation.details_corrected',
			entityType: 'reservation',
			entityId: input.reservationId,
			// What kind of information, never the values.
			metadata: { changed: result.changed },
		});
	}
	return result;
}

/**
 * Moves the note and the tags from one address to another. Where the new address has a note
 * already, both texts are kept, the old one after; the tags are joined without doubles.
 */
async function moveGuestNotes(tx: typeof db, oldKey: string, newKey: string, now: Date) {
	const [stillKept] = await tx
		.select({ id: reservations.id })
		.from(reservations)
		.where(sql`lower(btrim(${reservations.guestEmail})) = ${oldKey}`)
		.limit(1);
	if (stillKept) return;

	const [oldNote] = await tx.select().from(guestNotes).where(eq(guestNotes.email, oldKey));
	if (!oldNote) return;
	await tx.delete(guestNotes).where(eq(guestNotes.email, oldKey));

	const [newNote] = await tx.select().from(guestNotes).where(eq(guestNotes.email, newKey));
	const texts = [newNote?.note, oldNote.note].filter((text): text is string => !!text && text.trim().length > 0);
	const tags = [...new Set([...(newNote?.tags ?? []), ...oldNote.tags])];
	const values = {
		note: texts.length > 0 ? texts.join('\n\n') : null,
		tags,
		updatedBy: oldNote.updatedBy,
		updatedAt: now,
	};
	if (newNote) {
		await tx.update(guestNotes).set(values).where(eq(guestNotes.email, newKey));
	} else {
		await tx.insert(guestNotes).values({ email: newKey, ...values });
	}
}

function write(
	reservationId: string,
	shown: GuestDetailsFields,
	typed: GuestDetailsFields
): Promise<CorrectGuestDetailsResult> {
	return db.transaction(async (tx: typeof db): Promise<CorrectGuestDetailsResult> => {
		const [row] = await tx.select().from(reservations).where(eq(reservations.id, reservationId)).for('update');
		if (!row) return { ok: false, error: 'Cette réservation n’existe plus. Rechargez la page.' };
		// A name written again here would never be erased a second time.
		if (row.guestEmail === ANONYMISED_EMAIL) {
			return { ok: false, error: 'Les informations de ce client ont été effacées : elles ne peuvent plus être modifiées.' };
		}

		const current = clean({
			...nameOf({ firstName: row.guestFirstName, lastName: row.guestLastName, fullName: row.guestName }),
			email: row.guestEmail ?? '',
			phone: row.guestPhone ?? '',
			dietary: row.dietaryRequirements ?? '',
		});
		const changes = (name: keyof GuestDetailsFields) => typed[name] !== shown[name] && typed[name] !== current[name];
		const next = { ...current };
		for (const name of Object.keys(next) as (keyof GuestDetailsFields)[]) {
			if (changes(name)) next[name] = typed[name];
		}

		const nameChanged = next.firstName !== current.firstName || next.lastName !== current.lastName;
		const emailChanged = next.email !== current.email;
		const phoneChanged = next.phone !== current.phone;
		const dietaryChanged = next.dietary !== current.dietary;

		if (nameChanged) {
			if (!next.firstName && !next.lastName) return refused('firstName', 'Il faut le prénom ou le nom du client.');
			for (const part of ['firstName', 'lastName'] as const) {
				if (next[part].length > NAME_PART_MAX_LENGTH) return refused(part, 'Le prénom et le nom font au plus 100 caractères.');
			}
		}
		if (emailChanged && next.email && !z.string().max(255).email().safeParse(next.email).success) {
			return refused('email', 'Adresse email non valide.');
		}
		if (phoneChanged) {
			const problem = phoneProblem(next.phone);
			if (problem) return refused('phone', problem);
		}
		// Who booked must stay reachable. A party that came without a booking has no Ticket to send.
		const mobile = ticketMobile(next.phone);
		if (row.origin !== 'walk_in' && !next.email && !mobile) {
			const textsOn = isTwilioEnabled();
			if (emailChanged) return refused('email', unreachableFr(textsOn));
			if (phoneChanged && ticketMobile(current.phone)) return refused('phone', unreachableFr(textsOn));
		}
		if (dietaryChanged && next.dietary.length > DIETARY_REQUIREMENTS_MAX_LENGTH) {
			return refused('dietary', `${DIETARY_REQUIREMENTS_MAX_LENGTH} caractères au plus.`);
		}

		const changed: GuestDetailsKind[] = [];
		const values: Partial<typeof reservations.$inferInsert> = {};
		if (nameChanged) {
			changed.push('name');
			values.guestFirstName = next.firstName;
			values.guestLastName = next.lastName;
			values.guestName = joinName(next.firstName, next.lastName);
		}
		if (emailChanged) {
			changed.push('email');
			values.guestEmail = next.email || null;
		}
		if (phoneChanged) {
			changed.push('phone');
			values.guestPhone = next.phone || null;
		}
		if (emailChanged || phoneChanged) {
			// Texts follow the address that goes, and stay with the one that comes back.
			if (!next.email && mobile) values.notificationPreference = 'sms';
			else if (next.email && row.notificationPreference === 'sms') values.notificationPreference = 'both';
		}
		if (dietaryChanged) {
			changed.push('allergy');
			// Written with its consent, erased with it.
			values.dietaryRequirements = next.dietary || null;
			values.dietaryConsentAt = next.dietary ? new Date() : null;
		}
		if (changed.length > 0) {
			await tx
				.update(reservations)
				.set({ ...values, updatedAt: new Date() })
				.where(eq(reservations.id, reservationId));
		}
		// The note and the tags are the Guest's: they follow the address, unless another Reservation still keeps it.
		const oldKey = normaliseEmail(current.email);
		const newKey = normaliseEmail(next.email);
		if (emailChanged && oldKey && newKey && oldKey !== newKey) {
			await moveGuestNotes(tx, oldKey, newKey, new Date());
		}
		return { ok: true, changed, email: emailChanged ? next.email || null : null };
	});
}
