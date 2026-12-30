import { env } from '../env';
import { escapeHtml } from '#lib/utils/html.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { formatSeatingDate, formatSeatingTime, type ServiceKind } from '#lib/utils/event-time.ts';
import { freedWords, mealName } from '#lib/utils/waitlist-words.ts';
import type { queueEmail } from '../jobs/process-email-queue';

export interface WaitlistSeating {
	event: { id: string; timeZone: string; titleEn: string | null; titleFr: string | null };
	kind: ServiceKind;
	startTime: Date;
	price: { amount: number; currency: string } | null;
	free: number | null;
}

type Person = { id: string; name: string; email: string; quantity: number };

/** The same message in one language, line by line. */
function wording(person: Person, seating: WaitlistSeating, lang: 'fr' | 'en') {
	const { event, startTime, price, free } = seating;
	const french = lang === 'fr';
	const title = (french ? event.titleFr || event.titleEn : event.titleEn || event.titleFr) ?? '';
	const day = formatSeatingDate(startTime, event.timeZone, lang);
	const hour = formatSeatingTime(startTime, event.timeZone, lang);
	const each = price && formatCurrency(price.amount, price.currency, french ? 'fr-FR' : 'en-GB');
	const { quantity } = person;
	return {
		hello: french ? `Bonjour ${person.name},` : `Hello ${person.name},`,
		news: freedWords(free)[lang],
		title,
		when: `${mealName(seating.kind, lang)}, ${day} ${french ? 'à' : 'at'} ${french ? hour.replace(':', ' h ') : hour}`,
		price: each && (french ? `${each} par personne` : `${each} per person`),
		asked: french
			? `Votre demande : ${quantity} place${quantity > 1 ? 's' : ''}.`
			: `Your request: ${quantity} place${quantity > 1 ? 's' : ''}.`,
		book: french ? 'Réserver' : 'Book',
	};
}

function subjectWords(free: number | null): string {
	if (free === 0) return 'Liste d’attente / Waitlist';
	return free === 1 ? 'Une place libre / A place is free' : 'Des places libres / Places are free';
}

/**
 * The email to someone who waits, in French then in English: the Waitlist does not keep the
 * language they were reading.
 */
export function waitlistEmail(person: Person, seating: WaitlistSeating): Parameters<typeof queueEmail>[0] {
	const url = `${env.PUBLIC_URL}/events/${seating.event.id}`;
	const both = [wording(person, seating, 'fr'), wording(person, seating, 'en')];
	const [fr, en] = both;

	const text = both.map((words) =>
		[words.hello, '', words.news, '', words.title, words.when, ...(words.price ? [words.price] : []), '', words.asked, `${words.book} : ${url}`]
			.join('\n')
	);
	text[1] = text[1].replace(`${en.book} : `, `${en.book}: `);

	const part = (words: typeof fr, lang: 'fr' | 'en') => `
  <div lang="${lang}" style="border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0;">${escapeHtml(words.hello)}</p>
    <p style="margin: 0 0 16px 0;">${escapeHtml(words.news)}</p>
    <p style="margin: 0 0 16px 0;">
      <strong>${escapeHtml(words.title)}</strong><br>
      ${escapeHtml(words.when)}${words.price ? `<br>\n      ${escapeHtml(words.price)}` : ''}
    </p>
    <p style="margin: 0 0 24px 0;">${escapeHtml(words.asked)}</p>
    <p style="margin: 0; text-align: center;">
      <a href="${url}" style="display: inline-block; background-color: #1a1a1a; color: #ffffff; text-decoration: none; padding: 12px 32px; font-weight: 600;">${words.book}</a>
    </p>
  </div>`;

	return {
		type: 'contact_notification',
		recipient: person.email,
		subject: `${subjectWords(seating.free)} : ${fr.title}`,
		textBody: text.join('\n\n---\n\n'),
		htmlBody: `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(fr.title)}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; font-size: 16px; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">${part(fr, 'fr')}${part(en, 'en')}
  <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">Germinal</p>
</body>
</html>`,
		metadata: { waitlistEntryId: person.id },
	};
}

/**
 * The email to someone whose request ran out without a place, in French then in English, as
 * `waitlistEmail` is: the Waitlist does not keep the language they were reading.
 */
export function endedEmail(
	person: { email: string },
	seating: { event: WaitlistSeating['event']; startTime: Date }
): Parameters<typeof queueEmail>[0] {
	const url = `${env.PUBLIC_URL}/events/${seating.event.id}`;
	const line = (lang: 'fr' | 'en') => {
		const french = lang === 'fr';
		const title = (french ? seating.event.titleFr || seating.event.titleEn : seating.event.titleEn || seating.event.titleFr) ?? '';
		const day = formatSeatingDate(seating.startTime, seating.event.timeZone, lang);
		const hour = formatSeatingTime(seating.startTime, seating.event.timeZone, lang);
		const when = `${day} ${french ? 'à' : 'at'} ${french ? hour.replace(':', ' h ') : hour}`;
		return french
			? {
				subject: 'Votre demande de place a pris fin',
				text: `Nous n’avons pas pu vous proposer de place pour ${title}, ${when}. Votre demande a pris fin.`,
				again: 'Vous pouvez en faire une nouvelle sur la page de l’événement :',
			}
			: {
				subject: 'Your request for a place has ended',
				text: `We could not offer you a place for ${title}, ${when}. Your request has ended.`,
				again: 'You can make a new one on the event page:',
			};
	};
	const both = [line('fr'), line('en')];
	const [fr, en] = both;
	const part = (words: typeof fr, lang: 'fr' | 'en') => `
  <div lang="${lang}" style="border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0;">${escapeHtml(words.text)}</p>
    <p style="margin: 0;">${escapeHtml(words.again)}<br><a href="${url}" style="color: #1a1a1a;">${url}</a></p>
  </div>`;

	return {
		type: 'waitlist_ended',
		recipient: person.email,
		subject: `${fr.subject} / ${en.subject}`,
		textBody: both.map((words) => `${words.text}\n${words.again} ${url}`).join('\n\n---\n\n'),
		htmlBody: `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(fr.subject)}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; font-size: 16px; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">${part(fr, 'fr')}${part(en, 'en')}
  <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">Germinal</p>
</body>
</html>`,
	};
}
