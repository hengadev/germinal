import { logger } from '#lib/server/logger.ts';
import { env, isBrevoConfigured } from '../env';
import { adminLink, staffLink } from '../app-urls.ts';
import { sendBrevoEmail } from './brevo';
import type { ContactEmailData } from '#lib/types/contact.ts';
import type { RefundedReservationState, TicketEmailData } from '#lib/types/reservations.ts';
import type { NotifiedEvent } from './staff-notifications';
import { formatCurrency } from '#lib/utils/currency.ts';
import { balanceToCollect, paidOnSite } from '#lib/utils/balance-due.ts';
import { refundArrival } from '#lib/utils/deposit-refund.ts';
import { escapeHtml, escapeHtmlAttr } from '#lib/utils/html.ts';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import { formatSeatingDateTime } from '#lib/utils/event-time.ts';
import { bookedUnitPriceAmount } from '#lib/utils/seating-price.ts';
import { localizedText } from '#lib/utils/event-text.ts';
import { localizedPracticalInfo } from '#lib/utils/practical-info.ts';
import { LINK_LASTS } from '#lib/utils/password-links.ts';

// An Event may be published with English text missing (ADR 0008): the
// emails fall back to the other language rather than print "null". Which
// one leads depends on the email's language (issue 026): English first in
// English, French first in French.
function eventTitleOf(event: { titleEn: string | null; titleFr: string | null }, lang: 'fr' | 'en' = 'en'): string {
	return lang === 'fr'
		? event.titleFr || event.titleEn || ''
		: event.titleEn || event.titleFr || '';
}

function eventLocationOf(event: { locationEn: string | null; locationFr?: string | null }, lang: 'fr' | 'en' = 'en'): string {
	return lang === 'fr'
		? event.locationFr || event.locationEn || ''
		: event.locationEn || event.locationFr || '';
}

/** The email's language as a currency locale (issue 026): amounts are
 * formatted the French way in a French email. */
function currencyLocaleOf(lang: 'fr' | 'en'): string {
	return lang === 'fr' ? 'fr-FR' : 'en-US';
}

/** The Event's venue columns the emails may show (issue 040). */
interface VenueAddressEvent {
	locationEn: string | null;
	locationFr?: string | null;
	venueNameEn?: string | null;
	venueNameFr?: string | null;
	streetAddressEn?: string | null;
	streetAddressFr?: string | null;
	cityEn?: string | null;
	cityFr?: string | null;
	countryEn?: string | null;
	countryFr?: string | null;
	postalCode?: string | null;
	practicalInfoEn?: string | null;
	practicalInfoFr?: string | null;
}

/**
 * The venue's name and address (issue 040), one line each, in the email's
 * language (issue 026). Empty when the
 * Event has no address, so the location line stands in.
 */
function venueAddressLinesOf(event: VenueAddressEvent, lang: 'fr' | 'en' = 'en'): string[] {
	const pick = (en: string | null | undefined, fr: string | null | undefined) =>
		lang === 'fr' ? fr || en || '' : en || fr || '';
	const venue = pick(event.venueNameEn, event.venueNameFr);
	const street = pick(event.streetAddressEn, event.streetAddressFr);
	const cityLine = [event.postalCode ?? '', pick(event.cityEn, event.cityFr)]
		.filter((part) => part.trim() !== '')
		.join(' ');
	const country = pick(event.countryEn, event.countryFr);
	return [venue, street, cityLine, country].map((line) => line.trim()).filter(Boolean);
}

/** Where the email points the Guest: the venue's address when there is
 * one, else the Event's location line. */
function venueOf(event: VenueAddressEvent, lang: 'fr' | 'en' = 'en'): string[] {
	const lines = venueAddressLinesOf(event, lang);
	return lines.length > 0 ? lines : [eventLocationOf(event, lang)].filter((line) => line !== '');
}

function formatInquiryType(type: string): string {
	const map: Record<string, string> = {
		collaboration: 'Collaboration',
		new_project: 'New Project',
		join_roster: 'Join Roster',
		private_event: 'Private Event',
		other: 'Other',
	};
	return map[type] || type;
}

function generateTextTemplate(data: ContactEmailData): string {
	return `
New Contact Form Submission

From: ${data.name} (${data.email})
${data.company ? `Company/Organization: ${data.company}` : ''}
Inquiry Type: ${formatInquiryType(data.inquiryType)}
${data.occasion ? `Occasion: ${data.occasion}` : ''}
${data.preferredDates ? `Preferred Dates: ${data.preferredDates}` : ''}
${data.guestCount ? `Number of Guests: ${data.guestCount}` : ''}
${data.budget ? `Budget: ${data.budget}` : ''}
Submitted: ${data.submittedAt.toLocaleString('en-US', { timeZone: 'UTC' })} UTC

Message:
${data.message}

---
${data.ipAddress ? `IP Address: ${data.ipAddress}` : ''}
This is an automated notification from the Germinal contact form.
  `.trim();
}

function generateHtmlTemplate(data: ContactEmailData): string {
	return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Contact Form Submission</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 16px 0; color: #1a1a1a; font-size: 24px;">New Contact Form Submission</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">Received ${data.submittedAt.toLocaleString('en-US', { timeZone: 'UTC' })} UTC</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Name:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${escapeHtml(data.name)}
        </td>
      </tr>
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Email:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <a href="mailto:${escapeHtmlAttr(data.email)}" style="color: #007bff; text-decoration: none;">${escapeHtml(data.email)}</a>
        </td>
      </tr>
      ${data.company ? `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Company/Organization:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${escapeHtml(data.company)}
        </td>
      </tr>
      ` : ''}
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Inquiry Type:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${escapeHtml(formatInquiryType(data.inquiryType))}
        </td>
      </tr>
      ${data.occasion ? `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Occasion:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${escapeHtml(data.occasion)}
        </td>
      </tr>
      ` : ''}
      ${data.preferredDates ? `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Preferred Dates:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${escapeHtml(data.preferredDates)}
        </td>
      </tr>
      ` : ''}
      ${data.guestCount ? `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Number of Guests:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${data.guestCount}
        </td>
      </tr>
      ` : ''}
      ${data.budget ? `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef;">
          <strong style="color: #495057;">Budget:</strong>
        </td>
        <td style="padding: 12px 0; border-bottom: 1px solid #e9ecef; color: #212529;">
          ${escapeHtml(data.budget)}
        </td>
      </tr>
      ` : ''}
    </table>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <h3 style="margin: 0 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">Message:</h3>
    <p style="margin: 0; color: #212529; white-space: pre-wrap;">${escapeHtml(data.message)}</p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px;">
      ${data.ipAddress ? `IP Address: ${data.ipAddress}<br>` : ''}
      This is an automated notification from the Germinal contact form.
    </p>
  </div>
</body>
</html>
  `.trim();
}

export async function sendContactEmail(data: ContactEmailData): Promise<void> {
	if (!isBrevoConfigured()) {
		logger.info({
			to: env.CONTACT_EMAIL,
			from: `${env.SMTP_FROM_NAME} <${env.SMTP_FROM_EMAIL}>`,
			subject: `New Contact Form Submission from ${data.name}`,
			content: generateTextTemplate(data),
		}, '📧 Brevo not configured - email would have been sent');
		return;
	}

	try {
		// Sent through Brevo, not SES; replying from the inbox answers the visitor.
		const messageId = await sendBrevoEmail(env.BREVO_API_KEY, {
			sender: { email: env.SMTP_FROM_EMAIL, name: env.SMTP_FROM_NAME },
			to: [{ email: env.CONTACT_EMAIL }],
			replyTo: { email: data.email, name: data.name },
			subject: `New Contact Form Submission from ${data.name}`,
			textContent: generateTextTemplate(data),
			htmlContent: generateHtmlTemplate(data),
		});
		logger.info({ messageId }, '📧 Contact email sent successfully');
	} catch (error) {
		logger.error({ err: error }, '❌ Failed to send contact email');
		throw new Error('Failed to send email notification');
	}
}

/**
 * What was paid at the venue, and what a Ticket email still asks for there: it
 * is sent again after the party may have paid, so never the first Balance. It
 * only goes to a booking that stands, whatever the status of the row it was
 * read from.
 */
function atTheVenue(data: TicketEmailData): { paid: number; left: number } {
	const party = { ...data.reservation, status: 'confirmed', giftCardPaidAtDoor: data.giftCardPaidAtDoor };
	return { paid: paidOnSite(party), left: balanceToCollect(party) ?? 0 };
}

export function generateTicketTextTemplate(data: TicketEmailData): string {
	// Issue 026: the email is written in the Guest's language, defaulting
	// to English when it is unknown (null).
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const money = (n: number, c: string) => formatCurrency(n, c, currencyLocaleOf(lang));
	// The venue's address and the Practical Info (issue 040): what a Guest
	// needs to arrive. The Practical Info falls back to the other language;
	// empty renders no section at all.
	const where = venueOf(data.event, lang);
	const practicalInfo = localizedPracticalInfo(data.event, lang);
	const venue = atTheVenue(data);

	const L = fr ? {
		heading: 'Confirmation de votre billet',
		greeting: `Bonjour ${data.guestName},`,
		confirmed: `Vos billets pour ${eventTitleOf(data.event, lang)} sont confirmés !`,
		details: "DÉTAILS DE L'ÉVÉNEMENT :",
		practicalInfo: 'INFOS PRATIQUES :',
		tickets: 'BILLETS :',
		total: 'Total :',
		extras: 'Suppléments',
		depositPaid: 'Acompte payé :',
		giftCardPaid: 'dont payé par carte cadeau :',
		paidOnSite: 'Réglé sur place :',
		balanceDue: 'Reste à régler sur place :',
		balanceSettled: 'Solde réglé',
		view: 'VOIR VOS BILLETS :',
		present: 'Présentez ce lien ou le QR code à l’entrée de l’événement.',
		calendar: 'AJOUTER AU CALENDRIER :',
		closing: 'À bientôt !',
		footer: 'Ceci est une confirmation automatique de Germinal.',
	} : {
		heading: 'Your Ticket Confirmation',
		greeting: `Hi ${data.guestName},`,
		confirmed: `Your tickets for ${eventTitleOf(data.event, lang)} are confirmed!`,
		details: 'EVENT DETAILS:',
		practicalInfo: 'PRACTICAL INFO:',
		tickets: 'TICKETS:',
		total: 'Total: ',
		extras: 'Extras',
		depositPaid: 'Deposit paid: ',
		giftCardPaid: 'of which by gift card: ',
		paidOnSite: 'Paid at the venue: ',
		balanceDue: 'Balance due at the venue: ',
		balanceSettled: 'Balance settled',
		view: 'VIEW YOUR TICKETS:',
		present: 'Present this link or QR code at the event entrance.',
		calendar: 'ADD TO CALENDAR:',
		closing: 'See you there!',
		footer: 'This is an automated confirmation from Germinal.',
	};

	return `
${L.heading}

${L.greeting}

${L.confirmed}

${L.details}
${seatingTitle(data.session, lang, { timeZone: data.event.timeZone })}
${formatSeatingDateTime(data.session.startTime, data.event.timeZone, lang)}
${where.join('\n')}
${practicalInfo ? `\n${L.practicalInfo}\n${practicalInfo}` : ''}

${L.tickets}
${data.reservation.quantity} × ${money(bookedUnitPriceAmount(data.reservation), data.reservation.currency)}${(data.extras ?? []).map((extra) => `
${extra.quantity} × ${localizedText(extra.nameEn, extra.nameFr, lang)} — ${money(extra.unitPrice * extra.quantity, data.reservation.currency)}`).join('')}
${L.total}${money(data.reservation.totalAmount, data.reservation.currency)}${data.reservation.balanceAmount > 0 ? `
${L.depositPaid}${money(data.reservation.depositAmount, data.reservation.currency)}${data.reservation.giftCardAmount > 0 ? `
${L.giftCardPaid}${money(data.reservation.giftCardAmount, data.reservation.currency)}` : ''}${venue.paid > 0 ? `
${L.paidOnSite}${money(venue.paid, data.reservation.currency)}` : ''}
${venue.left > 0 ? `${L.balanceDue}${money(venue.left, data.reservation.currency)}` : L.balanceSettled}` : ''}

${L.view}
${env.PUBLIC_URL}/tickets/${data.accessToken}

${L.present}
${data.googleCalendarUrl ? `\n${L.calendar}\n${data.googleCalendarUrl}` : ''}

${L.closing}

---
${L.footer}
  `.trim();
}

export function generateTicketHtmlTemplate(data: TicketEmailData): string {
	// Issue 026: the email is written in the Guest's language, defaulting
	// to English when it is unknown (null).
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const money = (n: number, c: string) => formatCurrency(n, c, currencyLocaleOf(lang));
	// The venue's address and the Practical Info (issue 040): what a Guest
	// needs to arrive. The Practical Info falls back to the other language;
	// empty renders no section at all.
	const where = venueOf(data.event, lang);
	const practicalInfo = localizedPracticalInfo(data.event, lang);
	const venue = atTheVenue(data);

	const L = fr ? {
		htmlTitle: 'Confirmation de votre billet',
		heading: '🎫 Confirmation de votre billet',
		order: 'Commande #',
		greeting: `Bonjour ${escapeHtml(data.guestName)},`,
		confirmedPrefix: 'Vos billets pour <strong>',
		confirmedSuffix: '</strong> sont confirmés !',
		details: "Détails de l'événement",
		practicalInfoHeading: 'Infos pratiques',
		tickets: 'Billets',
		total: 'Total',
		extras: 'Suppléments',
		depositPaid: 'Acompte payé',
		giftCardPaid: 'dont payé par carte cadeau',
		paidOnSite: 'Réglé sur place',
		balanceDue: 'Reste à régler sur place',
		balanceSettled: 'Solde réglé',
		button: 'Voir vos billets',
		qrHint: 'Présentez ce QR code à l’entrée de l’événement',
		calendar: 'Ajouter au calendrier',
		footer: 'Ceci est une confirmation automatique de Germinal.<br>Si vous avez des questions, n’hésitez pas à nous contacter.',
	} : {
		htmlTitle: 'Your Ticket Confirmation',
		heading: '🎫 Ticket Confirmation',
		order: 'Order #',
		greeting: `Hi ${escapeHtml(data.guestName)},`,
		confirmedPrefix: 'Your tickets for <strong>',
		confirmedSuffix: '</strong> are confirmed!',
		details: 'Event Details',
		practicalInfoHeading: 'Practical Info',
		tickets: 'Tickets',
		total: 'Total',
		extras: 'Extras',
		depositPaid: 'Deposit paid',
		giftCardPaid: 'of which by gift card',
		paidOnSite: 'Paid at the venue',
		balanceDue: 'Balance due at the venue',
		balanceSettled: 'Balance settled',
		button: 'View Your Tickets',
		qrHint: 'Present this QR code at the event entrance',
		calendar: 'Add to your calendar',
		footer: 'This is an automated confirmation from Germinal.<br>If you have any questions, please contact us.',
	};

	return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${L.htmlTitle}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">${L.heading}</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">${L.order}${data.reservation.id.substring(0, 8)}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.greeting}</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.confirmedPrefix}${escapeHtml(eventTitleOf(data.event, lang))}${L.confirmedSuffix}</p>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.details}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(seatingTitle(data.session, lang, { timeZone: data.event.timeZone }))}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.session.startTime, data.event.timeZone, lang)}
        </td>
      </tr>
      ${where.map((line) => `
      <tr>
        <td style="padding: 4px 0; color: #6c757d;">
          ${escapeHtml(line)}
        </td>
      </tr>`).join('')}
    </table>
${practicalInfo ? `
    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.practicalInfoHeading}</h3>
    <p style="margin: 0; color: #212529; white-space: pre-wrap;">${escapeHtml(practicalInfo)}</p>
` : ''}

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.tickets}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;">
          ${data.reservation.quantity} × ${money(bookedUnitPriceAmount(data.reservation), data.reservation.currency)}
        </td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; text-align: right;">
          ${money(data.reservation.totalAmount, data.reservation.currency)}
        </td>
      </tr>
${(data.extras ?? []).map((extra) => `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;">
          ${L.extras} — ${escapeHtml(localizedText(extra.nameEn, extra.nameFr, lang))} × ${extra.quantity}
        </td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; text-align: right;">
          ${money(extra.unitPrice * extra.quantity, data.reservation.currency)}
        </td>
      </tr>`).join('')}
      <tr>
        <td style="padding: 12px 0; font-weight: 600;">${L.total}</td>
        <td style="padding: 12px 0; text-align: right; font-weight: 600;">
          ${money(data.reservation.totalAmount, data.reservation.currency)}
        </td>
      </tr>${data.reservation.balanceAmount > 0 ? `
      <tr>
        <td style="padding: 8px 0; border-top: 1px solid #e9ecef;">${L.depositPaid}</td>
        <td style="padding: 8px 0; border-top: 1px solid #e9ecef; text-align: right;">
          ${money(data.reservation.depositAmount, data.reservation.currency)}
        </td>
      </tr>${data.reservation.giftCardAmount > 0 ? `
      <tr>
        <td style="padding: 8px 0;">${L.giftCardPaid}</td>
        <td style="padding: 8px 0; text-align: right;">
          ${money(data.reservation.giftCardAmount, data.reservation.currency)}
        </td>
      </tr>` : ''}${venue.paid > 0 ? `
      <tr>
        <td style="padding: 8px 0;">${L.paidOnSite}</td>
        <td style="padding: 8px 0; text-align: right;">
          ${money(venue.paid, data.reservation.currency)}
        </td>
      </tr>` : ''}
      <tr>${venue.left > 0 ? `
        <td style="padding: 8px 0; font-weight: 600;">${L.balanceDue}</td>
        <td style="padding: 8px 0; text-align: right; font-weight: 600;">
          ${money(venue.left, data.reservation.currency)}
        </td>` : `
        <td colspan="2" style="padding: 8px 0; font-weight: 600;">${L.balanceSettled}</td>`}
      </tr>` : ''}
    </table>

    <div style="margin-top: 24px; text-align: center;">
      <a href="${env.PUBLIC_URL}/tickets/${data.accessToken}"
         style="display: inline-block; background-color: #007bff; color: white; text-decoration: none; padding: 12px 32px; border-radius: 6px; font-weight: 600;">
        ${L.button}
      </a>
    </div>

    ${data.qrCode ? `
    <div style="margin-top: 24px; text-align: center;">
      <p style="margin: 0 0 12px 0; font-size: 14px; color: #6c757d;">${L.qrHint}</p>
      <img src="${data.qrCode}" alt="Entry QR Code" width="200" height="200" style="display: block; margin: 0 auto; border: 1px solid #e9ecef; border-radius: 8px;" />
    </div>
    ` : ''}

    ${data.googleCalendarUrl || data.icsUrl ? `
    <div style="margin-top: 24px; text-align: center; border-top: 1px solid #e9ecef; padding-top: 20px;">
      <p style="margin: 0 0 12px 0; font-size: 14px; color: #6c757d; font-weight: 600;">${L.calendar}</p>
      <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
        ${data.googleCalendarUrl ? `<a href="${escapeHtmlAttr(data.googleCalendarUrl)}" style="display: inline-block; background-color: #ffffff; border: 1px solid #e9ecef; color: #495057; text-decoration: none; padding: 8px 20px; border-radius: 6px; font-size: 14px;">Google Calendar</a>` : ''}
        ${data.icsUrl ? `<a href="${escapeHtmlAttr(data.icsUrl)}" style="display: inline-block; background-color: #ffffff; border: 1px solid #e9ecef; color: #495057; text-decoration: none; padding: 8px 20px; border-radius: 6px; font-size: 14px;">Download .ics</a>` : ''}
      </div>
    </div>
    ` : ''}
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      ${L.footer}
    </p>
  </div>
</body>
</html>
  `.trim();
}

export async function sendTicketConfirmationEmail(
	data: TicketEmailData,
	/** `now`: whoever asks waits to know that Brevo has taken it, and it throws when not. */
	{ now = false }: { now?: boolean } = {}
): Promise<void> {
	// A Walk-in (issue 020) may have no email at all: nobody to send to.
	if (!data.guestEmail) {
		logger.info({ reservationId: data.reservation.id }, '🎫 No guest email - ticket confirmation email skipped');
		return;
	}

	// Generate QR code — non-fatal: email still sends if this fails
	let qrCode: string | undefined;
	try {
		const QRCode = await import('qrcode');
		qrCode = await QRCode.toDataURL(
			`${env.PUBLIC_URL}/tickets/${data.accessToken}`,
			{
				width: 300,
				margin: 2,
				color: {
					dark: '#1a1a1a',
					light: '#ffffff',
				},
			}
		);
	} catch (err) {
		logger.warn({ err }, 'QR code generation failed — sending email without QR code');
	}

	// Generate calendar links
	const { generateGoogleCalendarUrl } = await import('../utils/calendar');
	const googleCalendarUrl = generateGoogleCalendarUrl(data.event, data.session);
	const icsUrl = `${env.PUBLIC_URL}/api/events/${data.event.id}/sessions/${data.session.id}/calendar.ics`;

	const textBody = generateTicketTextTemplate({
		...data,
		qrCode,
		googleCalendarUrl,
		icsUrl,
	});

	const htmlBody = generateTicketHtmlTemplate({
		...data,
		qrCode,
		googleCalendarUrl,
		icsUrl,
	});

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.guestEmail,
			accessToken: data.accessToken,
			ticketUrl: `${env.PUBLIC_URL}/tickets/${data.accessToken}`,
		}, '🎫 Brevo not configured - ticket confirmation email would be sent');
		return;
	}

	// Queued for delivery with automatic retry, unless someone waits for the answer.
	const { queueEmail, sendEmailNow } = await import('../jobs/process-email-queue');
	const lang = data.locale ?? 'en';
	await (now ? sendEmailNow : queueEmail)({
		type: 'ticket_confirmation',
		recipient: data.guestEmail,
		subject: lang === 'fr'
			? `Vos billets - ${eventTitleOf(data.event, lang)}`
			: `Your Tickets - ${eventTitleOf(data.event, lang)}`,
		textBody,
		htmlBody,
		metadata: {
			reservationId: data.reservation.id,
			accessToken: data.accessToken,
			guestName: data.guestName,
		},
	});
	logger.info({ to: data.guestEmail }, now ? '🎫 Ticket confirmation email sent' : '📋 Ticket confirmation email queued');
}

/**
 * Generate event reminder email text template
 */
export function generateEventReminderTextTemplate(data: TicketEmailData & { daysUntil: number }): string {
	// Issue 026: the email is written in the Guest's language, defaulting
	// to English when it is unknown (null).
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const timePhrase = fr
		? (data.daysUntil === 1 ? 'demain' : `dans ${data.daysUntil} jours`)
		: (data.daysUntil === 1 ? 'tomorrow' : `in ${data.daysUntil} days`);
	// The venue's address and the Practical Info (issue 040): what a Guest
	// needs to arrive. The Practical Info falls back to the other language;
	// empty renders no section at all.
	const where = venueOf(data.event, lang);
	const practicalInfo = localizedPracticalInfo(data.event, lang);

	const L = fr ? {
		heading: `Rappel d’événement : ${eventTitleOf(data.event, lang)}`,
		greeting: `Bonjour ${data.guestName},`,
		reminder: `Petit rappel : votre événement a lieu ${timePhrase} !`,
		details: "DÉTAILS DE L'ÉVÉNEMENT :",
		practicalInfo: 'INFOS PRATIQUES :',
		tickets: 'BILLETS :',
		view: 'VOIR VOS BILLETS :',
		closing: 'Nous nous réjouissons de vous y voir !',
		footer: 'Ceci est un rappel automatique de Germinal.',
	} : {
		heading: `Event Reminder: ${eventTitleOf(data.event, lang)}`,
		greeting: `Hi ${data.guestName},`,
		reminder: `This is a friendly reminder that your event is coming up ${timePhrase}!`,
		details: 'EVENT DETAILS:',
		practicalInfo: 'PRACTICAL INFO:',
		tickets: 'TICKETS:',
		view: 'VIEW YOUR TICKETS:',
		closing: 'We look forward to seeing you there!',
		footer: 'This is an automated reminder from Germinal.',
	};

	return `
${L.heading}

${L.greeting}

${L.reminder}

${L.details}
${seatingTitle(data.session, lang, { timeZone: data.event.timeZone })}
${formatSeatingDateTime(data.session.startTime, data.event.timeZone, lang)}
${where.join('\n')}
${practicalInfo ? `\n${L.practicalInfo}\n${practicalInfo}` : ''}

${L.tickets}
${data.reservation.quantity} × ${formatCurrency(bookedUnitPriceAmount(data.reservation), data.reservation.currency)}

${L.view}
${env.PUBLIC_URL}/tickets/${data.accessToken}

${L.closing}

---
${L.footer}
  `.trim();
}

/**
 * Generate event reminder email HTML template
 */
export function generateEventReminderHtmlTemplate(data: TicketEmailData & { daysUntil: number }): string {
	// Issue 026: the email is written in the Guest's language, defaulting
	// to English when it is unknown (null).
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const timePhrase = fr
		? (data.daysUntil === 1 ? 'demain' : `dans ${data.daysUntil} jours`)
		: (data.daysUntil === 1 ? 'tomorrow' : `in ${data.daysUntil} days`);
	// The venue's address and the Practical Info (issue 040): what a Guest
	// needs to arrive. The Practical Info falls back to the other language;
	// empty renders no section at all.
	const where = venueOf(data.event, lang);
	const practicalInfo = localizedPracticalInfo(data.event, lang);

	const L = fr ? {
		htmlTitle: 'Rappel d’événement',
		heading: '🔔 Rappel d’événement',
		banner: `Votre événement a lieu ${timePhrase} !`,
		greeting: `Bonjour ${escapeHtml(data.guestName)},`,
		reminderPrefix: 'Petit rappel : <strong>',
		reminderSuffix: `</strong> a lieu ${timePhrase}.`,
		details: "Détails de l'événement",
		practicalInfoHeading: 'Infos pratiques',
		tickets: 'Vos billets',
		button: 'Voir vos billets',
		closing: 'Nous nous réjouissons de vous y voir !',
		footer: 'Ceci est un rappel automatique de Germinal.<br>Si vous avez des questions, n’hésitez pas à nous contacter.',
	} : {
		htmlTitle: 'Event Reminder',
		heading: '🔔 Event Reminder',
		banner: `Your event is coming up ${timePhrase}!`,
		greeting: `Hi ${escapeHtml(data.guestName)},`,
		reminderPrefix: 'This is a friendly reminder that <strong>',
		reminderSuffix: `</strong> is coming up ${timePhrase}.`,
		details: 'Event Details',
		practicalInfoHeading: 'Practical Info',
		tickets: 'Your Tickets',
		button: 'View Your Tickets',
		closing: 'We look forward to seeing you there!',
		footer: 'This is an automated reminder from Germinal.<br>If you have any questions, please contact us.',
	};

	return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${L.htmlTitle}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">${L.heading}</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">${L.banner}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.greeting}</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.reminderPrefix}${escapeHtml(eventTitleOf(data.event, lang))}${L.reminderSuffix}</p>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.details}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(seatingTitle(data.session, lang, { timeZone: data.event.timeZone }))}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.session.startTime, data.event.timeZone, lang)}
        </td>
      </tr>
      ${where.map((line) => `
      <tr>
        <td style="padding: 4px 0; color: #6c757d;">
          ${escapeHtml(line)}
        </td>
      </tr>`).join('')}
    </table>
${practicalInfo ? `
    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.practicalInfoHeading}</h3>
    <p style="margin: 0; color: #212529; white-space: pre-wrap;">${escapeHtml(practicalInfo)}</p>
` : ''}

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.tickets}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;">
          ${data.reservation.quantity} × ${formatCurrency(bookedUnitPriceAmount(data.reservation), data.reservation.currency)}
        </td>
      </tr>
    </table>

    <div style="margin-top: 24px; text-align: center;">
      <a href="${env.PUBLIC_URL}/tickets/${data.accessToken}"
         style="display: inline-block; background-color: #007bff; color: white; text-decoration: none; padding: 12px 32px; border-radius: 6px; font-weight: 600;">
        ${L.button}
      </a>
    </div>

    <p style="margin: 24px 0 0 0; font-size: 14px; color: #6c757d; text-align: center;">
      ${L.closing}
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      ${L.footer}
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Send event reminder email
 */
export async function sendEventReminderEmail(data: TicketEmailData & { daysUntil: number }): Promise<void> {
	// A Walk-in (issue 020) may have no email at all: nobody to remind.
	if (!data.guestEmail) {
		logger.info({ reservationId: data.reservation.id }, '🔔 No guest email - event reminder email skipped');
		return;
	}
	const textBody = generateEventReminderTextTemplate(data);
	const htmlBody = generateEventReminderHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.guestEmail,
			event: eventTitleOf(data.event, data.locale ?? 'en'),
			daysUntil: data.daysUntil,
		}, '🔔 Brevo not configured - event reminder email would be sent');
		return;
	}

	// Always queue for delivery with automatic retry
	const { queueEmail } = await import('../jobs/process-email-queue');
	const lang = data.locale ?? 'en';
	const timePhrase = lang === 'fr'
		? (data.daysUntil === 1 ? 'demain' : `dans ${data.daysUntil} jours`)
		: (data.daysUntil === 1 ? 'tomorrow' : `in ${data.daysUntil} days`);
	await queueEmail({
		type: 'event_reminder',
		recipient: data.guestEmail,
		subject: lang === 'fr'
			? `Rappel : ${eventTitleOf(data.event, lang)} a lieu ${timePhrase}`
			: `Reminder: ${eventTitleOf(data.event, lang)} is coming up ${timePhrase}`,
		textBody,
		htmlBody,
		metadata: {
			reservationId: data.reservation.id,
			accessToken: data.accessToken,
			guestName: data.guestName,
			daysUntil: data.daysUntil.toString(),
		},
	});
	logger.info({ to: data.guestEmail }, '📋 Event reminder email queued');
}

// ============================================
// GUEST CANCELLATION / REFUND EMAILS
// ============================================

export interface CancellationEmailData {
	guestEmail: string | null;
	guestName: string;
	eventTitle: string;
	sessionTitle: string;
	sessionStartTime: Date;
	/** The Event's Time Zone: the Seating's time is shown on its clock. */
	timeZone: string;
	reservationId: string;
	/** Issue 026: the Reservation's language. Null falls back to English. */
	locale: 'fr' | 'en' | null;
}

export interface RefundEmailData {
	guestEmail: string | null;
	guestName: string;
	eventTitle: string;
	sessionTitle: string;
	sessionStartTime: Date;
	/** The Event's Time Zone: the Seating's time is shown on its clock. */
	timeZone: string;
	reservationId: string;
	amount: number;
	/** The part of it that went back on a gift card, not through the bank. */
	giftCardAmount?: number;
	currency: string;
	isPartialRefund: boolean;
	/** What becomes of the Reservation. Absent, it was cancelled. */
	reservationState?: RefundedReservationState;
	/** Issue 026: the Reservation's language. Null falls back to English. */
	locale: 'fr' | 'en' | null;
}

export function generateCancellationTextTemplate(data: CancellationEmailData): string {
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';

	const L = fr ? {
		heading: 'Réservation annulée',
		greeting: `Bonjour ${data.guestName},`,
		cancelled: `Votre réservation pour ${data.eventTitle} a été annulée.`,
		details: 'DÉTAILS DE LA RÉSERVATION :',
		id: 'Numéro de réservation : ',
		contact: 'Si vous n’êtes pas à l’origine de cette annulation ou si vous avez des questions, n’hésitez pas à nous contacter.',
		footer: 'Ceci est une notification automatique de Germinal.',
	} : {
		heading: 'Reservation Cancelled',
		greeting: `Hi ${data.guestName},`,
		cancelled: `Your reservation for ${data.eventTitle} has been cancelled.`,
		details: 'RESERVATION DETAILS:',
		id: 'Reservation ID: ',
		contact: "If you didn't request this cancellation or have any questions, please contact us.",
		footer: 'This is an automated notification from Germinal.',
	};

	return `
${L.heading}

${L.greeting}

${L.cancelled}

${L.details}
${data.sessionTitle}
${formatSeatingDateTime(data.sessionStartTime, data.timeZone, lang)}

${L.id}${data.reservationId.substring(0, 8)}

${L.contact}

---
${L.footer}
  `.trim();
}

function generateCancellationHtmlTemplate(data: CancellationEmailData): string {
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';

	const L = fr ? {
		htmlTitle: 'Réservation annulée',
		heading: 'Réservation annulée',
		order: 'Réservation n° ',
		greeting: `Bonjour ${escapeHtml(data.guestName)},`,
		cancelledPrefix: 'Votre réservation pour <strong>',
		cancelledSuffix: '</strong> a été annulée.',
		details: 'Détails de la réservation',
		contact: 'Si vous n’êtes pas à l’origine de cette annulation ou si vous avez des questions, n’hésitez pas à nous contacter.',
		footer: 'Ceci est une notification automatique de Germinal.',
	} : {
		htmlTitle: 'Reservation Cancelled',
		heading: 'Reservation Cancelled',
		order: 'Reservation #',
		greeting: `Hi ${escapeHtml(data.guestName)},`,
		cancelledPrefix: 'Your reservation for <strong>',
		cancelledSuffix: '</strong> has been cancelled.',
		details: 'Reservation Details',
		contact: "If you didn't request this cancellation or have any questions, please contact us.",
		footer: 'This is an automated notification from Germinal.',
	};

	return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${L.htmlTitle}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">${L.heading}</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">${L.order}${escapeHtml(data.reservationId.substring(0, 8))}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.greeting}</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.cancelledPrefix}${escapeHtml(data.eventTitle)}${L.cancelledSuffix}</p>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.details}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(data.sessionTitle)}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.sessionStartTime, data.timeZone, lang)}
        </td>
      </tr>
    </table>

    <p style="margin: 24px 0 0 0; font-size: 14px; color: #6c757d;">
      ${L.contact}
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      ${L.footer}
    </p>
  </div>
</body>
</html>
  `.trim();
}

export interface ModifiedEmailData {
	guestEmail: string | null;
	guestName: string;
	eventTitle: string;
	sessionTitle: string;
	sessionStartTime: Date;
	/** The Event's Time Zone: the Seating's time is shown on its clock. */
	timeZone: string;
	reservationId: string;
	accessToken: string;
	/** Issue 025: the Reservation's language. Null (unknown, Walk-ins,
	 * older Reservations) falls back to English, as before. */
	locale: 'fr' | 'en' | null;
	/** Issue 046: set when the change is a party-size change (not a Move):
	 * the new number of Guests and what is left to pay on site. */
	partyChange?: {
		quantity: number;
		balanceDue: number;
		currency: string;
		/** Issue 047: refunded when the removal went past the Balance into
		 * the Deposit already paid. */
		refundedAmount?: number;
		/** The part of it that went back on a gift card, not through the bank. */
		giftCardAmount?: number;
	};
}

/** When the Guest finds what a smaller party gives back. */
function modifiedRefundArrival(change: NonNullable<ModifiedEmailData['partyChange']>, lang: 'fr' | 'en'): string {
	return refundArrival(
		{ amount: change.refundedAmount ?? 0, giftCardAmount: change.giftCardAmount, currency: change.currency },
		lang,
		lang === 'fr'
			? 'Il apparaît généralement sur votre relevé sous 5 à 10 jours ouvrés, selon votre banque.'
			: 'It typically appears on your statement within 5-10 business days, depending on your bank.'
	);
}

export function generateModifiedTextTemplate(data: ModifiedEmailData): string {
	const lang = data.locale ?? 'en';
	const money = (n: number) => formatCurrency(n, data.partyChange?.currency ?? 'EUR', currencyLocaleOf(lang));
	if (lang === 'fr') {
		return `
Réservation modifiée

Bonjour ${data.guestName},

${data.partyChange
		? `Le nombre de personnes de votre réservation pour ${data.eventTitle} a été modifié : vous êtes désormais ${data.partyChange.quantity} personne${data.partyChange.quantity > 1 ? 's' : ''}.

${data.partyChange.balanceDue > 0
			? `Reste à payer sur place : ${money(data.partyChange.balanceDue)}`
			: 'Il ne reste rien à payer sur place.'}
${data.partyChange.refundedAmount
			? `Montant remboursé : ${money(data.partyChange.refundedAmount)}
${modifiedRefundArrival(data.partyChange, lang)}`
			: ''}

SÉANCE :
${data.sessionTitle}
${formatSeatingDateTime(data.sessionStartTime, data.timeZone, 'fr')}`
		: `Votre réservation pour ${data.eventTitle} a été déplacée vers une autre séance.

NOUVELLE SÉANCE :
${data.sessionTitle}
${formatSeatingDateTime(data.sessionStartTime, data.timeZone, 'fr')}`}

Vos billets restent valables, inutile de réserver à nouveau :
${env.PUBLIC_URL}/tickets/${data.accessToken}

Si vous avez des questions, n'hésitez pas à nous contacter.

---
Ceci est une notification automatique de Germinal.
  `.trim();
	}
	return `
Reservation Modified

Hi ${data.guestName},

${data.partyChange
		? `The number of people on your reservation for ${data.eventTitle} has been changed: you are now ${data.partyChange.quantity} ${data.partyChange.quantity > 1 ? 'people' : 'person'}.

${data.partyChange.balanceDue > 0
			? `Left to pay on site: ${money(data.partyChange.balanceDue)}`
			: 'There is nothing left to pay on site.'}
${data.partyChange.refundedAmount
			? `Amount refunded: ${money(data.partyChange.refundedAmount)}
${modifiedRefundArrival(data.partyChange, lang)}`
			: ''}

SEATING:
${data.sessionTitle}
${formatSeatingDateTime(data.sessionStartTime, data.timeZone, 'en')}`
		: `Your reservation for ${data.eventTitle} has been moved to another seating.

NEW SEATING:
${data.sessionTitle}
${formatSeatingDateTime(data.sessionStartTime, data.timeZone, 'en')}`}

Your tickets remain valid — no need to book again:
${env.PUBLIC_URL}/tickets/${data.accessToken}

If you have any questions, please contact us.

---
This is an automated notification from Germinal.
  `.trim();
}

function generateModifiedHtmlTemplate(data: ModifiedEmailData): string {
	const lang = data.locale ?? 'en';
	const money = (n: number) => formatCurrency(n, data.partyChange?.currency ?? 'EUR', currencyLocaleOf(lang));
	if (data.partyChange) {
		return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${lang === 'fr' ? 'Réservation modifiée' : 'Reservation Modified'}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">${lang === 'fr' ? 'Réservation modifiée' : 'Reservation Modified'}</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">${lang === 'fr' ? 'Réservation n°' : 'Reservation #'}${escapeHtml(data.reservationId.substring(0, 8))}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">${lang === 'fr' ? `Bonjour ${escapeHtml(data.guestName)},` : `Hi ${escapeHtml(data.guestName)},`}</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">
      ${lang === 'fr'
		? `Le nombre de personnes de votre réservation pour <strong>${escapeHtml(data.eventTitle)}</strong> a été modifié : vous êtes désormais <strong>${data.partyChange.quantity}</strong> personne${data.partyChange.quantity > 1 ? 's' : ''}.`
		: `The number of people on your reservation for <strong>${escapeHtml(data.eventTitle)}</strong> has been changed: you are now <strong>${data.partyChange.quantity}</strong> ${data.partyChange.quantity > 1 ? 'people' : 'person'}.`}
    </p>

    <div style="background-color: #f8f9fa; border-radius: 6px; padding: 16px; margin: 0 0 16px 0;">
      <p style="margin: 0; font-size: 15px;">
        <strong>${lang === 'fr' ? 'Reste à payer sur place :' : 'Left to pay on site:'}</strong> ${money(data.partyChange.balanceDue)}
      </p>
      ${data.partyChange.refundedAmount
		? `<p style="margin: 12px 0 0 0; font-size: 15px;">
        <strong>${lang === 'fr' ? 'Montant remboursé :' : 'Amount refunded:'}</strong> ${money(data.partyChange.refundedAmount)}
      </p>
      <p style="margin: 4px 0 0 0; font-size: 14px; color: #6c757d;">
        ${modifiedRefundArrival(data.partyChange, lang)}
      </p>`
		: ''}
    </div>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${lang === 'fr' ? 'Séance' : 'Seating'}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(data.sessionTitle)}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.sessionStartTime, data.timeZone, lang)}
        </td>
      </tr>
    </table>

    <p style="margin: 24px 0 0 0;">
      <a href="${env.PUBLIC_URL}/tickets/${data.accessToken}" style="display: inline-block; background-color: #1a1a1a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600;">${lang === 'fr' ? 'Voir vos billets' : 'View your tickets'}</a>
    </p>

    <p style="margin: 24px 0 0 0; font-size: 14px; color: #6c757d;">
      ${lang === 'fr' ? 'Vos billets restent valables — inutile de réserver à nouveau. Si vous avez des questions, n’hésitez pas à nous contacter.' : 'Your tickets remain valid — no need to book again. If you have any questions, please contact us.'}
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      ${lang === 'fr' ? 'Ceci est une notification automatique de Germinal.' : 'This is an automated notification from Germinal.'}
    </p>
  </div>
</body>
</html>
  `.trim();
	}
	if (lang === 'fr') {
		return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Réservation modifiée</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">Réservation modifiée</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">Réservation #${escapeHtml(data.reservationId.substring(0, 8))}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">Bonjour ${escapeHtml(data.guestName)},</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">Votre réservation pour <strong>${escapeHtml(data.eventTitle)}</strong> a été déplacée vers une autre séance.</p>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">Nouvelle séance</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(data.sessionTitle)}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.sessionStartTime, data.timeZone, 'fr')}
        </td>
      </tr>
    </table>

    <p style="margin: 24px 0 0 0;">
      <a href="${env.PUBLIC_URL}/tickets/${data.accessToken}" style="display: inline-block; background-color: #1a1a1a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600;">Voir vos billets</a>
    </p>

    <p style="margin: 24px 0 0 0; font-size: 14px; color: #6c757d;">
      Vos billets restent valables, inutile de réserver à nouveau. Si vous avez des questions, n'hésitez pas à nous contacter.
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      Ceci est une notification automatique de Germinal.
    </p>
  </div>
</body>
</html>
  `.trim();
	}
	return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reservation Modified</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">Reservation Modified</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">Reservation #${escapeHtml(data.reservationId.substring(0, 8))}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${escapeHtml(data.guestName)},</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">Your reservation for <strong>${escapeHtml(data.eventTitle)}</strong> has been moved to another seating.</p>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">New Seating</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(data.sessionTitle)}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.sessionStartTime, data.timeZone, 'en')}
        </td>
      </tr>
    </table>

    <p style="margin: 24px 0 0 0;">
      <a href="${env.PUBLIC_URL}/tickets/${data.accessToken}" style="display: inline-block; background-color: #1a1a1a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600;">View your tickets</a>
    </p>

    <p style="margin: 24px 0 0 0; font-size: 14px; color: #6c757d;">
      Your tickets remain valid — no need to book again. If you have any questions, please contact us.
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      This is an automated notification from Germinal.
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Notify a Guest that Staff Moved their Reservation to another Seating of
 * the same Service (issue 022): same menu, same price — only the time
 * changed. Their Ticket keeps working, so the email links to it.
 */
export async function sendReservationModifiedEmail(data: ModifiedEmailData): Promise<boolean> {
	// Without an email (e.g. a Walk-in) there is nobody to notify.
	if (!data.guestEmail) return false;
	const textBody = generateModifiedTextTemplate(data);
	const htmlBody = generateModifiedHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.guestEmail,
			reservationId: data.reservationId,
		}, '📧 Brevo not configured - modified email would be sent');
		return false;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	const lang = data.locale ?? 'en';
	await queueEmail({
		type: 'reservation_modified',
		recipient: data.guestEmail,
		subject: lang === 'fr' ? `Réservation modifiée - ${data.eventTitle}` : `Reservation Modified - ${data.eventTitle}`,
		textBody,
		htmlBody,
		metadata: {
			reservationId: data.reservationId,
			accessToken: data.accessToken,
			guestName: data.guestName,
		},
	});
	logger.info({ to: data.guestEmail }, '📋 Modified reservation email queued');
	return true;
}

/**
 * Notify a Guest that their Reservation has been cancelled, with no money
 * changing hands (e.g. a comp Reservation, or an Admin cancellation that
 * doesn't involve a refund). For cancellations that also involve a refund,
 * use `sendRefundEmail` instead — it covers both in one notification.
 */
export async function sendCancellationEmail(data: CancellationEmailData): Promise<void> {
	// A Walk-in (issue 020) may have no email: nobody to notify.
	if (!data.guestEmail) return;
	const textBody = generateCancellationTextTemplate(data);
	const htmlBody = generateCancellationHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.guestEmail,
			reservationId: data.reservationId,
		}, '📧 Brevo not configured - cancellation email would be sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	const lang = data.locale ?? 'en';
	await queueEmail({
		type: 'reservation_cancelled',
		recipient: data.guestEmail,
		subject: lang === 'fr'
			? `Réservation annulée - ${data.eventTitle}`
			: `Reservation Cancelled - ${data.eventTitle}`,
		textBody,
		htmlBody,
		metadata: {
			reservationId: data.reservationId,
			guestName: data.guestName,
		},
	});
	logger.info({ to: data.guestEmail }, '📋 Cancellation email queued');
}

export interface ThankYouEmailData {
	guestEmail: string | null;
	guestName: string;
	eventTitle: string;
	/** The Event's message, in the email's language, with empty falling
	 * back to the other one (issue 054). Paragraphs, plain text. */
	message: string;
	/** Optional link: its label (same fallback as the message) and URL. */
	linkUrl: string | null;
	linkLabel: string | null;
	reservationId: string;
	/** Issue 026: the Reservation's language. Null falls back to English. */
	locale: 'fr' | 'en' | null;
}

export function generateThankYouTextTemplate(data: ThankYouEmailData): string {
	const fr = (data.locale ?? 'en') === 'fr';
	const paragraphs = data.message.split(/\n\s*\n/).filter((p) => p.trim() !== '');
	const link = data.linkUrl
		? `${data.linkLabel ?? data.linkUrl}\n${data.linkUrl}`
		: '';

	const heading = fr ? 'Merci d’avoir été des nôtres' : 'Thank you for joining us';
	const greeting = fr ? `Bonjour ${data.guestName},` : `Hi ${data.guestName},`;
	const intro = fr
		? `Merci d’avoir assisté à ${data.eventTitle}. Nous avons été ravis de vous accueillir.`
		: `Thank you for attending ${data.eventTitle}. It was a pleasure to have you with us.`;
	const linkLabel = fr ? 'POUR ALLER PLUS LOIN :' : 'FURTHER READING:';
	const closing = fr ? 'À très bientôt,' : 'See you soon,';
	const signature = fr ? 'L’équipe Germinal' : 'The Germinal team';
	const footer = fr
		? 'Ceci est un message de service de Germinal.'
		: 'This is a service message from Germinal.';

	return `
${heading}

${greeting}

${intro}

${paragraphs.join('\n\n')}
${link ? `\n\n${linkLabel}\n${link}` : ''}

${closing}
${signature}

---
${footer}
  `.trim();
}

function generateThankYouHtmlTemplate(data: ThankYouEmailData): string {
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const paragraphs = data.message.split(/\n\s*\n/).filter((p) => p.trim() !== '');
	const link = data.linkUrl
		? `<p style="margin: 24px 0;"><a href="${escapeHtmlAttr(data.linkUrl)}" style="color: #1a1a1a; font-weight: 600;">${escapeHtml(data.linkLabel ?? data.linkUrl)}</a></p>`
		: '';

	const L = fr ? {
		title: 'Merci d’avoir été des nôtres',
		heading: 'Merci d’avoir été des nôtres',
		greeting: `Bonjour ${escapeHtml(data.guestName)},`,
		intro: `Merci d’avoir assisté à <strong>${escapeHtml(data.eventTitle)}</strong>. Nous avons été ravis de vous accueillir.`,
		closing: 'À très bientôt,',
		signature: 'L’équipe Germinal',
		footer: 'Ceci est un message de service de Germinal.',
	} : {
		title: 'Thank you for joining us',
		heading: 'Thank you for joining us',
		greeting: `Hi ${escapeHtml(data.guestName)},`,
		intro: `Thank you for attending <strong>${escapeHtml(data.eventTitle)}</strong>. It was a pleasure to have you with us.`,
		closing: 'See you soon,',
		signature: 'The Germinal team',
		footer: 'This is a service message from Germinal.',
	};

	return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${L.title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f9fa; font-family: Arial, Helvetica, sans-serif;">
  <div style="max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #ffffff;">
    <h1 style="margin: 0 0 24px 0; font-size: 22px; color: #212529;">${L.heading}</h1>
    <p style="margin: 0 0 16px 0; color: #212529;">${L.greeting}</p>
    <p style="margin: 0 0 16px 0; color: #212529;">${L.intro}</p>
    ${paragraphs.map((p) => `<p style="margin: 0 0 16px 0; color: #212529; white-space: pre-wrap;">${escapeHtml(p)}</p>`).join('\n')}
    ${link}
    <p style="margin: 24px 0 0 0; color: #212529;">
      ${L.closing}<br>
      <strong>${L.signature}</strong>
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      ${L.footer}
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * The post-event Thank-you (issue 054): a service message — no
 * unsubscribe from news — queued the morning after a Day to Guests who
 * came.
 */
export async function sendThankYouEmail(data: ThankYouEmailData): Promise<void> {
	// A Walk-in (issue 020) may have no email: nobody to thank by mail.
	if (!data.guestEmail) return;
	const textBody = generateThankYouTextTemplate(data);
	const htmlBody = generateThankYouHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.guestEmail,
			reservationId: data.reservationId,
		}, '📧 Brevo not configured - thank-you email would be sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	const lang = data.locale ?? 'en';
	await queueEmail({
		type: 'thank_you',
		recipient: data.guestEmail,
		subject: lang === 'fr'
			? `Merci — ${data.eventTitle}`
			: `Thank you — ${data.eventTitle}`,
		textBody,
		htmlBody,
		metadata: {
			reservationId: data.reservationId,
			guestName: data.guestName,
		},
	});
	logger.info({ to: data.guestEmail }, '📋 Thank-you email queued');
}

export interface GiftCardEmailData {
	recipientEmail: string | null;
	recipientName: string | null;
	/** Formatted code, e.g. GERM-7ZK9-M3XT. */
	code: string;
	/** Minor units (cents). */
	amount: number;
	/** What is left on it, for a card sent again: part of it may have been spent. */
	balance?: number;
	expiry: Date;
	message: string | null;
	/** The printable card page (issue 064), included when present. */
	printUrl?: string | null;
}

/** Said right after the card's value, which would mislead alone once part of it is spent. */
function giftCardLeftText({ amount, balance = amount }: GiftCardEmailData): string {
	if (balance >= amount) return '';
	return balance > 0
		? ` Il vous reste ${formatCurrency(balance, 'EUR', 'fr-FR')} à utiliser.`
		: ' Elle a déjà été utilisée en entier.';
}

export function generateGiftCardTextTemplate(data: GiftCardEmailData): string {
	const intro = data.recipientName
		? `Bonjour ${data.recipientName},`
		: 'Bonjour,';
	const message = data.message?.trim()
		? `Un mot vous accompagne :

${data.message.trim()}`
		: '';
	return `
Votre carte cadeau Germinal

${intro}

Voici votre carte cadeau d'une valeur de ${formatCurrency(data.amount, 'EUR', 'fr-FR')}.${giftCardLeftText(data)}

Code : ${data.code}
Valable jusqu'au ${data.expiry.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })}.
${data.printUrl ? `Carte imprimable : ${data.printUrl}\n` : ''}${message ? `\n${message}\n` : ''}
Présentez ce code lors de vos réservations pour l'utiliser.

À très bientôt,
L'équipe Germinal

---
Ceci est un message de service de Germinal.
  `.trim();
}

function generateGiftCardHtmlTemplate(data: GiftCardEmailData): string {
	const message = data.message?.trim()
		? `<p style="margin: 0 0 16px 0; color: #212529; white-space: pre-wrap;">${escapeHtml(data.message.trim())}</p>`
		: '';
	return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Votre carte cadeau Germinal</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f9fa; font-family: Arial, Helvetica, sans-serif;">
  <div style="max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #ffffff;">
    <h1 style="margin: 0 0 24px 0; font-size: 22px; color: #212529;">Votre carte cadeau Germinal</h1>
    <p style="margin: 0 0 16px 0; color: #212529;">${data.recipientName ? escapeHtml(`Bonjour ${data.recipientName},`) : 'Bonjour,'}</p>
    <p style="margin: 0 0 16px 0; color: #212529;">Voici votre carte cadeau d'une valeur de <strong>${formatCurrency(data.amount, 'EUR', 'fr-FR')}</strong>.${giftCardLeftText(data)}</p>
    <p style="margin: 24px 0; padding: 16px; background-color: #f8f9fa; border-radius: 8px; text-align: center; font-size: 20px; letter-spacing: 2px; color: #212529;"><strong>${escapeHtml(data.code)}</strong></p>
    <p style="margin: 0 0 16px 0; color: #212529;">Valable jusqu'au ${data.expiry.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })}.</p>
    ${data.printUrl ? `<p style="margin: 0 0 16px 0;"><a href="${data.printUrl}" style="color: #212529;">Imprimer la carte</a></p>` : ''}
    ${message}
    <p style="margin: 0 0 16px 0; color: #212529;">Présentez ce code lors de vos réservations pour l'utiliser.</p>
    <p style="margin: 24px 0 0 0; color: #212529;">
      À très bientôt,<br>
      <strong>L'équipe Germinal</strong>
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      Ceci est un message de service de Germinal.
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * The gift card email (issue 063): code, amount, expiry and message.
 * A service message, FR only, queued when a card is issued. With `now`, it
 * leaves while whoever asks waits, and throws when it did not.
 */
export async function sendGiftCardEmail(
	data: GiftCardEmailData,
	{ now = false }: { now?: boolean } = {}
): Promise<void> {
	if (!data.recipientEmail) return;
	const textBody = generateGiftCardTextTemplate(data);
	const htmlBody = generateGiftCardHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({ to: data.recipientEmail }, '📧 Brevo not configured - gift card email would be sent');
		return;
	}

	const { queueEmail, sendEmailNow } = await import('../jobs/process-email-queue');
	await (now ? sendEmailNow : queueEmail)({
		type: 'gift_card',
		recipient: data.recipientEmail,
		subject: 'Votre carte cadeau Germinal',
		textBody,
		htmlBody,
		metadata: { code: data.code, amount: data.amount }
	});
	logger.info({ to: data.recipientEmail }, now ? '📧 Gift card email sent' : '📋 Gift card email queued');
}

export interface GiftCardReceiptEmailData {
	buyerEmail: string;
	buyerName: string | null;
	recipientName: string | null;
	/** Set only when the card went straight to the recipient. */
	recipientEmail: string | null;
	/** Minor units (cents). */
	amount: number;
	delivery: 'buyer' | 'recipient';
	printUrl: string;
}

export function generateGiftCardReceiptTextTemplate(data: GiftCardReceiptEmailData): string {
	const intro = data.buyerName ? `Bonjour ${data.buyerName},` : 'Bonjour,';
	const sent = data.delivery === 'recipient'
		? `La carte a été envoyée à ${data.recipientName}${data.recipientEmail ? ` (${data.recipientEmail})` : ''}.`
		: 'La carte vous a été envoyée par e-mail.';
	return `
Votre achat de carte cadeau Germinal

${intro}

Merci pour votre achat d'une carte cadeau d'une valeur de ${formatCurrency(data.amount, 'EUR', 'fr-FR')}.
${sent}

Vous pouvez la retrouver et l'imprimer ici :
${data.printUrl}

À très bientôt,
L'équipe Germinal

---
Ceci est un message de service de Germinal.
  `.trim();
}

function generateGiftCardReceiptHtmlTemplate(data: GiftCardReceiptEmailData): string {
	const escape = (s: string) => escapeHtml(s);
	const sent = data.delivery === 'recipient'
		? `La carte a été envoyée à <strong>${escape(data.recipientName ?? '')}</strong>${data.recipientEmail ? ` (${escape(data.recipientEmail)})` : ''}.`
		: 'La carte vous a été envoyée par e-mail.';
	return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Votre achat de carte cadeau Germinal</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f9fa; font-family: Arial, Helvetica, sans-serif;">
  <div style="max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #ffffff;">
    <h1 style="margin: 0 0 24px 0; font-size: 22px; color: #212529;">Votre achat de carte cadeau Germinal</h1>
    <p style="margin: 0 0 16px 0; color: #212529;">${data.buyerName ? escape(`Bonjour ${data.buyerName},`) : 'Bonjour,'}</p>
    <p style="margin: 0 0 16px 0; color: #212529;">Merci pour votre achat d'une carte cadeau d'une valeur de <strong>${formatCurrency(data.amount, 'EUR', 'fr-FR')}</strong>.</p>
    <p style="margin: 0 0 16px 0; color: #212529;">${sent}</p>
    <p style="margin: 0 0 16px 0; color: #212529;"><a href="${data.printUrl}" style="color: #212529;">Imprimer la carte</a></p>
    <p style="margin: 24px 0 0 0; color: #212529;">
      À très bientôt,<br>
      <strong>L'équipe Germinal</strong>
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      Ceci est un message de service de Germinal.
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * The buyer's receipt for an online gift card purchase (issue 064): a
 * service message, FR only, queued once the card is issued. It never
 * shows the code — only where the card was sent and the printable link.
 */
export async function sendGiftCardReceiptEmail(data: GiftCardReceiptEmailData): Promise<void> {
	if (!data.buyerEmail) return;
	const textBody = generateGiftCardReceiptTextTemplate(data);
	const htmlBody = generateGiftCardReceiptHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({ to: data.buyerEmail }, '📧 Brevo not configured - gift card receipt would be sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: 'gift_card_receipt',
		recipient: data.buyerEmail,
		subject: 'Votre achat de carte cadeau Germinal',
		textBody,
		htmlBody,
		metadata: { amount: data.amount, delivery: data.delivery }
	});
	logger.info({ to: data.buyerEmail }, '📋 Gift card receipt email queued');
}

export interface NewsletterConfirmationEmailData {
	email: string;
	locale: string;
	confirmationToken: string;
}

/**
 * The newsletter double opt-in email (issue 053): sent only on a form
 * signup, with the confirmation link. In the visitor's language.
 */
export async function sendNewsletterConfirmationEmail(
	data: NewsletterConfirmationEmailData
): Promise<void> {
	const lang = data.locale === 'fr' ? 'fr' : 'en';
	const fr = lang === 'fr';
	const link = `${env.PUBLIC_URL}/newsletter/confirm?token=${data.confirmationToken}`;

	const L = fr ? {
		subject: 'Confirmez votre inscription à la lettre de Germinal',
		heading: 'Un dernier clic',
		intro: 'Vous avez demandé à recevoir les prochains événements de Germinal. Confirmez votre adresse pour terminer l’inscription :',
		linkLabel: 'Confirmer mon inscription',
		ignore: 'Si vous n’êtes pas à l’origine de cette demande, ignorez simplement ce message : rien ne sera enregistré sans confirmation.',
		footer: 'Ceci est un message de service de Germinal.',
	} : {
		subject: 'Confirm your subscription to Germinal\u2019s newsletter',
		heading: 'One last click',
		intro: 'You asked to hear about Germinal\u2019s next events. Confirm your address to finish signing up:',
		linkLabel: 'Confirm my subscription',
		ignore: 'If you did not ask for this, simply ignore this message: nothing is recorded without confirmation.',
		footer: 'This is a service message from Germinal.',
	};

	const textBody = `
${L.heading}

${L.intro}

${L.linkLabel}
${link}

${L.ignore}

---
${L.footer}
`.trim();

	const htmlBody = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(L.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f9fa; font-family: Arial, Helvetica, sans-serif;">
  <div style="max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #ffffff;">
    <h1 style="margin: 0 0 24px 0; font-size: 22px; color: #212529;">${escapeHtml(L.heading)}</h1>
    <p style="margin: 0 0 16px 0; color: #212529;">${escapeHtml(L.intro)}</p>
    <p style="margin: 24px 0;"><a href="${escapeHtmlAttr(link)}" style="color: #1a1a1a; font-weight: 600;">${escapeHtml(L.linkLabel)}</a></p>
    <p style="margin: 0 0 16px 0; color: #6c757d; font-size: 14px;">${escapeHtml(L.ignore)}</p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">${escapeHtml(L.footer)}</p>
  </div>
</body>
</html>
`.trim();

	if (!isBrevoConfigured()) {
		logger.info({ to: data.email }, '📧 Brevo not configured - newsletter confirmation email would be sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: 'newsletter_confirmation',
		recipient: data.email,
		subject: L.subject,
		textBody,
		htmlBody,
	});
	logger.info({ to: data.email }, '📋 Newsletter confirmation email queued');
}

/** The refund email's name, in its subject and at its top. Only a cancelled
 * Reservation calls its refund partial: a part of its money was kept. */
function refundLabelOf(data: RefundEmailData): string {
	const fr = data.locale === 'fr';
	const cancelled = (data.reservationState ?? 'cancelled') === 'cancelled';
	return data.isPartialRefund && cancelled
		? (fr ? 'Remboursement partiel effectué' : 'Partial Refund Processed')
		: (fr ? 'Remboursement effectué' : 'Refund Processed');
}

/** What was refunded, and what becomes of the Reservation. `strong` sets a
 * value off: in bold in the HTML, left as it is in the text. */
function refundSentence(data: RefundEmailData, strong: (value: string) => string): string {
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const amount = strong(formatCurrency(data.amount, data.currency, currencyLocaleOf(lang)));
	const event = strong(data.eventTitle);
	const state = data.reservationState ?? 'cancelled';

	if (state === 'cancelled') {
		return fr
			? `Votre réservation pour ${event} a été annulée et ${data.isPartialRefund ? 'un remboursement partiel' : 'un remboursement'} de ${amount} a été effectué.`
			: `Your reservation for ${event} has been cancelled and ${data.isPartialRefund ? 'a partial refund' : 'a refund'} of ${amount} has been processed.`;
	}
	const refunded = fr
		? `Nous vous avons remboursé ${amount} sur votre réservation pour ${event}.`
		: `We have refunded ${amount} on your reservation for ${event}.`;
	if (state === 'unmentioned') return refunded;
	return `${refunded} ${strong(fr ? 'Votre réservation reste valable.' : 'Your reservation is still valid.')}`;
}

function generateRefundTextTemplate(data: RefundEmailData): string {
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const money = (n: number, c: string) => formatCurrency(n, c, currencyLocaleOf(lang));
	const refundLabel = refundLabelOf(data);

	const L = fr ? {
		greeting: `Bonjour ${data.guestName},`,
		details: 'DÉTAILS DE LA RÉSERVATION :',
		id: 'Numéro de réservation : ',
		refundAmount: 'Montant remboursé : ',
		timeline: refundArrival(data, lang, 'Le remboursement apparaît généralement sur votre relevé sous 5 à 10 jours ouvrés, selon votre banque.'),
		footer: 'Ceci est une notification automatique de Germinal.',
	} : {
		greeting: `Hi ${data.guestName},`,
		details: 'RESERVATION DETAILS:',
		id: 'Reservation ID: ',
		refundAmount: 'Refund Amount: ',
		timeline: refundArrival(data, lang, 'Refunds typically appear on your statement within 5-10 business days, depending on your bank.'),
		footer: 'This is an automated notification from Germinal.',
	};

	return `
${refundLabel}

${L.greeting}

${refundSentence(data, (value) => value)}

${L.details}
${data.sessionTitle}
${formatSeatingDateTime(data.sessionStartTime, data.timeZone, lang)}

${L.id}${data.reservationId.substring(0, 8)}
${L.refundAmount}${money(data.amount, data.currency)}

${L.timeline}

---
${L.footer}
  `.trim();
}

function generateRefundHtmlTemplate(data: RefundEmailData): string {
	const lang = data.locale ?? 'en';
	const fr = lang === 'fr';
	const money = (n: number, c: string) => formatCurrency(n, c, currencyLocaleOf(lang));
	const refundLabel = refundLabelOf(data);

	const L = fr ? {
		order: 'Réservation n° ',
		greeting: `Bonjour ${escapeHtml(data.guestName)},`,
		details: 'Détails de la réservation',
		refundAmount: 'Montant remboursé',
		timeline: refundArrival(data, lang, 'Le remboursement apparaît généralement sur votre relevé sous 5 à 10 jours ouvrés, selon votre banque.'),
		footer: 'Ceci est une notification automatique de Germinal.',
	} : {
		order: 'Reservation #',
		greeting: `Hi ${escapeHtml(data.guestName)},`,
		details: 'Reservation Details',
		refundAmount: 'Refund Amount',
		timeline: refundArrival(data, lang, 'Refunds typically appear on your statement within 5-10 business days, depending on your bank.'),
		footer: 'This is an automated notification from Germinal.',
	};

	return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${refundLabel}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">💳 ${escapeHtml(refundLabel)}</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">${L.order}${escapeHtml(data.reservationId.substring(0, 8))}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <p style="margin: 0 0 16px 0; font-size: 16px;">${L.greeting}</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">
      ${refundSentence(data, (value) => `<strong>${escapeHtml(value)}</strong>`)}
    </p>

    <h3 style="margin: 24px 0 12px 0; color: #495057; font-size: 16px; font-weight: 600;">${L.details}</h3>
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; color: #212529;"><strong>${escapeHtml(data.sessionTitle)}</strong></td>
      </tr>
      <tr>
        <td style="padding: 8px 0; color: #6c757d;">
          ${formatSeatingDateTime(data.sessionStartTime, data.timeZone, lang)}
        </td>
      </tr>
      <tr>
        <td style="padding: 12px 0 0 0; font-weight: 600;">${L.refundAmount}</td>
      </tr>
      <tr>
        <td style="padding: 0 0 8px 0;">${escapeHtml(money(data.amount, data.currency))}</td>
      </tr>
    </table>

    <p style="margin: 24px 0 0 0; font-size: 14px; color: #6c757d;">
      ${L.timeline}
    </p>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      ${L.footer}
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Notify a Guest of a refund. Most come with the cancellation of their
 * Reservation: Admin-initiated refunds, and the Guest self-service
 * cancellation flow when a refund is issued. Those issued directly in the
 * Stripe dashboard arrive via its webhook, and may leave the Reservation as
 * it is: `reservationState` says which.
 */
export async function sendRefundEmail(data: RefundEmailData): Promise<void> {
	// A Walk-in (issue 020) may have no email: nobody to notify.
	if (!data.guestEmail) return;
	const textBody = generateRefundTextTemplate(data);
	const htmlBody = generateRefundHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.guestEmail,
			reservationId: data.reservationId,
			amount: data.amount,
			currency: data.currency,
		}, '📧 Brevo not configured - refund email would be sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	const lang = data.locale ?? 'en';
	await queueEmail({
		type: 'reservation_refunded',
		recipient: data.guestEmail,
		subject: `${refundLabelOf(data)} - ${data.eventTitle}`,
		textBody,
		htmlBody,
		metadata: {
			reservationId: data.reservationId,
			guestName: data.guestName,
			amount: data.amount.toString(),
			currency: data.currency,
			isPartialRefund: data.isPartialRefund.toString(),
		},
	});
	logger.info({ to: data.guestEmail }, '📋 Refund email queued');
}

// ============================================
// ADMIN DISPUTE ALERT EMAIL
// ============================================

export interface DisputeAlertEmailData {
	stripeDisputeId: string;
	paymentId: string;
	reservationId: string;
	guestName: string;
	guestEmail: string;
	eventTitle: string;
	amount: number;
	currency: string;
	reason: string | null;
	status: string;
	evidenceDueBy: Date | null;
}

function formatDisputeReason(reason: string | null): string {
	if (!reason) return 'Not specified';
	return reason.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDisputeStatus(status: string): string {
	return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function generateDisputeAlertTextTemplate(data: DisputeAlertEmailData): string {
	return `
Stripe Dispute Alert

A payment has been disputed and requires your attention.

Dispute ID: ${data.stripeDisputeId}
Status: ${formatDisputeStatus(data.status)}
Reason: ${formatDisputeReason(data.reason)}
Amount: ${formatCurrency(data.amount, data.currency)}
${data.evidenceDueBy ? `Evidence due by: ${data.evidenceDueBy.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}\n` : ''}
Event: ${data.eventTitle}
Guest: ${data.guestName} (${data.guestEmail})

Payment ID: ${data.paymentId}
Reservation ID: ${data.reservationId}

Please review this dispute in your Stripe dashboard.

---
This is an automated notification from Germinal.
  `.trim();
}

function generateDisputeAlertHtmlTemplate(data: DisputeAlertEmailData): string {
	return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Stripe Dispute Alert</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #fdf2f2; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #991b1b; font-size: 24px;">⚠️ Stripe Dispute Alert</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">A payment has been disputed and requires your attention.</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    <table style="width: 100%; border-collapse: collapse;">
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Dispute ID:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${escapeHtml(data.stripeDisputeId)}</td>
      </tr>
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Status:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${escapeHtml(formatDisputeStatus(data.status))}</td>
      </tr>
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Reason:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${escapeHtml(formatDisputeReason(data.reason))}</td>
      </tr>
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Amount:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${escapeHtml(formatCurrency(data.amount, data.currency))}</td>
      </tr>
      ${data.evidenceDueBy ? `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Evidence due by:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${data.evidenceDueBy.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}</td>
      </tr>
      ` : ''}
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Event:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${escapeHtml(data.eventTitle)}</td>
      </tr>
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef;"><strong style="color: #495057;">Guest:</strong></td>
        <td style="padding: 8px 0; border-bottom: 1px solid #e9ecef; color: #212529;">${escapeHtml(data.guestName)} (${escapeHtml(data.guestEmail)})</td>
      </tr>
      <tr>
        <td style="padding: 8px 0;"><strong style="color: #495057;">Payment ID:</strong></td>
        <td style="padding: 8px 0; color: #212529;">${escapeHtml(data.paymentId)}</td>
      </tr>
    </table>
  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px;">
      Please review this dispute in your Stripe dashboard.<br>
      This is an automated notification from Germinal.
    </p>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Notify the Admin (via CONTACT_EMAIL) that a Stripe dispute needs attention.
 * Uses the same reliable queue-with-retry infrastructure as other transactional emails.
 */
export async function sendDisputeAlertEmail(data: DisputeAlertEmailData): Promise<void> {
	const textBody = generateDisputeAlertTextTemplate(data);
	const htmlBody = generateDisputeAlertHtmlTemplate(data);

	if (!isBrevoConfigured()) {
		logger.info({
			to: env.CONTACT_EMAIL,
			disputeId: data.stripeDisputeId,
			paymentId: data.paymentId,
		}, '⚠️ Brevo not configured - dispute alert email would be sent');
		return;
	}

	// Always queue for delivery with automatic retry
	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: 'dispute_alert',
		recipient: env.CONTACT_EMAIL,
		subject: `⚠️ Stripe Dispute: ${formatCurrency(data.amount, data.currency)} — ${data.eventTitle}`,
		textBody,
		htmlBody,
		metadata: {
			stripeDisputeId: data.stripeDisputeId,
			paymentId: data.paymentId,
			reservationId: data.reservationId,
		},
	});
	logger.info({ disputeId: data.stripeDisputeId }, '📋 Dispute alert email queued');
}

// ============================================
// EMAILS TO THE TEAM
// Accounts, Assignments and Tasks: in French, like the Staff app and the Admin app.
// ============================================

/**
 * The frame these emails share: a heading, the text, a button, and the
 * button's address in full. `before` and `after` are HTML, already escaped.
 */
function teamEmailHtml(email: {
	title: string;
	heading: string;
	subheading: string;
	before: string;
	/** Without them, the email leads nowhere. */
	button?: string;
	url?: string;
	after?: string;
}): string {
	return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(email.title)}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
    <h2 style="margin: 0 0 8px 0; color: #1a1a1a; font-size: 24px;">${escapeHtml(email.heading)}</h2>
    <p style="margin: 0; color: #6c757d; font-size: 14px;">${escapeHtml(email.subheading)}</p>
  </div>

  <div style="background-color: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; padding: 24px; margin-bottom: 16px;">
    ${email.before.trim()}
${email.url ? `
    <div style="margin: 24px 0; text-align: center;">
      <a href="${escapeHtmlAttr(email.url)}"
         style="display: inline-block; background-color: #1a1a1a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600;">
        ${email.button}
      </a>
    </div>

    ${email.after ? `${email.after.trim()}\n\n    ` : ''}<p style="margin: 24px 0 0 0; font-size: 12px; color: #6c757d; overflow-wrap: break-word; word-break: break-word;">
      Le bouton ne fonctionne pas ? Copiez ce lien : ${email.url}
    </p>
` : ''}  </div>

  <div style="border-top: 1px solid #e9ecef; padding-top: 16px;">
    <p style="margin: 0; color: #6c757d; font-size: 12px; text-align: center;">
      Ceci est une notification automatique de Germinal.
    </p>
  </div>
</body>
</html>
	`.trim();
}

interface InviteEmailData {
	firstName: string;
	lastName: string;
	email: string;
	resetToken: string;
}

/** The same invitation for both apps: the account is ready, its password is still to choose. */
interface InviteApp {
	type: 'staff_invite' | 'admin_invite';
	/** As it reads after « sur le ». */
	name: string;
	/** As it reads after « vous y trouverez ». */
	contents: string;
	/** Who sends another link, as it reads after « à ». */
	helper: string;
	resetUrl: string;
	/** The app's address, as it is shown, and the page it opens on. */
	address: string;
	homeUrl: string;
}

function generateInviteTextTemplate(firstName: string, app: InviteApp): string {
	return `
Bienvenue dans l’équipe de Germinal

Bonjour ${firstName},

Votre compte est prêt sur le ${app.name} : vous y trouverez ${app.contents}. Il vous reste à choisir votre mot de passe.

CHOISIR MON MOT DE PASSE :
${app.resetUrl}

Ce lien est valable ${LINK_LASTS.invitation.said}. Passé ce délai, demandez-en un nouveau à ${app.helper}.

Ensuite, connectez-vous à cette adresse, avec votre email et votre mot de passe :
${app.homeUrl}

---
Ceci est une notification automatique de Germinal.
	`.trim();
}

function generateInviteHtmlTemplate(firstName: string, app: InviteApp): string {
	return teamEmailHtml({
		title: 'Bienvenue dans l’équipe de Germinal',
		heading: 'Bienvenue dans l’équipe',
		subheading: `Votre compte sur le ${app.name} de Germinal`,
		before: `
    <p style="margin: 0 0 16px 0; font-size: 16px;">Bonjour ${escapeHtml(firstName)},</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">Votre compte est prêt sur le <strong>${app.name}</strong> : vous y trouverez ${app.contents}. Il vous reste à choisir votre mot de passe.</p>`,
		button: 'Choisir mon mot de passe',
		url: app.resetUrl,
		after: `
    <p style="margin: 0 0 16px 0; font-size: 14px; color: #6c757d;">Ce lien est valable ${LINK_LASTS.invitation.said}. Passé ce délai, demandez-en un nouveau à ${app.helper}.</p>

    <p style="margin: 24px 0 0 0; font-size: 14px;">
      Ensuite, connectez-vous à cette adresse, avec votre email et votre mot de passe :<br>
      <a href="${app.homeUrl}" style="color: #1a1a1a;">${app.address}</a>
    </p>`,
	});
}

export async function sendStaffInviteEmail(data: InviteEmailData): Promise<void> {
	await sendInviteEmail(data, {
		type: 'staff_invite',
		name: 'portail staff',
		contents: 'les événements où vous travaillez et vos tâches',
		helper: 'un administrateur',
		resetUrl: staffLink(`/staff/reset-password/${data.resetToken}`),
		address: staffLink(),
		homeUrl: staffLink('/staff'),
	});
}

export async function sendAdminInviteEmail(data: InviteEmailData): Promise<void> {
	await sendInviteEmail(data, {
		type: 'admin_invite',
		name: 'back-office admin',
		contents: 'les événements, les réservations et l’équipe',
		helper: 'un autre administrateur',
		resetUrl: adminLink(`/admin/reset-password/${data.resetToken}`),
		address: adminLink(),
		homeUrl: adminLink('/admin'),
	});
}

async function sendInviteEmail(data: InviteEmailData, app: InviteApp): Promise<void> {
	if (!isBrevoConfigured()) {
		// Without the link: whoever reads the log could choose the password.
		logger.info({ to: data.email }, '📧 Brevo not configured - invite email would have been sent');
		return;
	}

	// Always queue for delivery with automatic retry
	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: app.type,
		recipient: data.email,
		subject: `Votre compte sur le ${app.name} de Germinal`,
		textBody: generateInviteTextTemplate(data.firstName, app),
		htmlBody: generateInviteHtmlTemplate(data.firstName, app),
		metadata: {
			email: data.email,
			name: `${data.firstName} ${data.lastName}`,
		},
	});
	logger.info({ to: data.email }, '📋 Invite email queued');
}

interface PasswordResetEmailData {
	email: string;
	resetToken: string;
}

/** The same email for both apps: a link to choose a password, the first one or a new one. */
interface PasswordResetApp {
	type: 'staff_password_reset' | 'admin_password_reset';
	/** As it reads after « sur le ». */
	name: string;
	resetUrl: string;
}

function generatePasswordResetTextTemplate({ name, resetUrl }: PasswordResetApp): string {
	return `
Choisissez votre mot de passe

Bonjour,

Voici un nouveau lien pour choisir votre mot de passe sur le ${name} de Germinal. Si vous en avez déjà un, il reste valable d’ici là.

CHOISIR MON MOT DE PASSE :
${resetUrl}

Ce lien est valable ${LINK_LASTS.password.said} et remplace les précédents. Passé ce délai, demandez-en un autre à un administrateur. Si vous n’avez rien demandé, prévenez-le aussi.

---
Ceci est une notification automatique de Germinal.
	`.trim();
}

function generatePasswordResetHtmlTemplate({ name, resetUrl }: PasswordResetApp): string {
	return teamEmailHtml({
		title: 'Choisissez votre mot de passe',
		heading: 'Choisissez votre mot de passe',
		subheading: `Votre compte sur le ${name} de Germinal`,
		before: `
    <p style="margin: 0 0 16px 0; font-size: 16px;">Bonjour,</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">Voici un nouveau lien pour choisir votre mot de passe sur le <strong>${name}</strong>. Si vous en avez déjà un, il reste valable d’ici là.</p>`,
		button: 'Choisir mon mot de passe',
		url: resetUrl,
		after: `
    <p style="margin: 0 0 16px 0; font-size: 14px; color: #6c757d;">Ce lien est valable ${LINK_LASTS.password.said} et remplace les précédents. Passé ce délai, demandez-en un autre à un administrateur. Si vous n’avez rien demandé, prévenez-le aussi.</p>`,
	});
}

export async function sendStaffPasswordResetEmail(data: PasswordResetEmailData): Promise<void> {
	await sendPasswordResetEmail(data, {
		type: 'staff_password_reset',
		name: 'portail staff',
		resetUrl: staffLink(`/staff/reset-password/${data.resetToken}`),
	});
}

export async function sendAdminPasswordResetEmail(data: PasswordResetEmailData): Promise<void> {
	await sendPasswordResetEmail(data, {
		type: 'admin_password_reset',
		name: 'back-office admin',
		resetUrl: adminLink(`/admin/reset-password/${data.resetToken}`),
	});
}

async function sendPasswordResetEmail(data: PasswordResetEmailData, app: PasswordResetApp): Promise<void> {
	const textBody = generatePasswordResetTextTemplate(app);
	const htmlBody = generatePasswordResetHtmlTemplate(app);

	if (!isBrevoConfigured()) {
		logger.info({ to: data.email }, '📧 Brevo not configured - password reset email would have been sent');
		return;
	}

	// Always queue for delivery with automatic retry
	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: app.type,
		recipient: data.email,
		subject: 'Choisissez votre mot de passe - Germinal',
		textBody,
		htmlBody,
		metadata: {
			email: data.email,
		},
	});
	logger.info({ to: data.email }, '📋 Password reset email queued');
}

interface AddressChange {
	firstName: string;
	/** The app they use: an Admin the Admin app, everyone else the Staff app. */
	role: 'admin' | 'staff';
	oldEmail: string;
	newEmail: string;
}

/**
 * An Admin has changed the address that someone signs in with: both addresses are told. The old
 * one may not be theirs any more: its email has no link, and does not say what the new one is.
 */
export async function sendAddressChangedEmails({ firstName, role, oldEmail, newEmail }: AddressChange): Promise<void> {
	const appName = role === 'admin' ? 'back-office admin' : 'portail staff';
	const homeUrl = role === 'admin' ? adminLink('/admin') : staffLink('/staff');
	const heading = 'L’adresse de votre compte a changé';
	const warning = 'Si vous ne vous y attendiez pas, prévenez un administrateur.';
	const toNew = `Un administrateur a changé l’adresse de votre compte sur le ${appName} de Germinal. Connectez-vous maintenant avec celle-ci, et le même mot de passe qu’avant.`;
	const toOld = `Un administrateur a changé l’adresse de votre compte sur le ${appName} de Germinal. Celle où vous lisez ce message ne sert plus à se connecter.`;

	const paragraph = (text: string) => `<p style="margin: 0 0 16px 0; font-size: 16px;">${escapeHtml(text)}</p>`;
	const messages = [
		{ recipient: newEmail, says: toNew, url: homeUrl },
		{ recipient: oldEmail, says: toOld, url: undefined },
	];

	if (!isBrevoConfigured()) {
		logger.info({ to: messages.map(({ recipient }) => recipient) }, '📧 Brevo not configured - address change emails would have been sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	for (const { recipient, says, url } of messages) {
		await queueEmail({
			type: 'account_address_changed',
			recipient,
			subject: `${heading} - Germinal`,
			textBody: [
				heading,
				`Bonjour ${firstName},`,
				says,
				...(url ? [`ME CONNECTER :\n${url}`] : []),
				warning,
				'---\nCeci est une notification automatique de Germinal.',
			].join('\n\n'),
			htmlBody: teamEmailHtml({
				title: heading,
				heading,
				subheading: `Votre compte sur le ${appName} de Germinal`,
				before: [`Bonjour ${firstName},`, says, warning].map(paragraph).join('\n    '),
				button: 'Me connecter',
				url,
			}),
			metadata: { email: recipient },
		});
	}
	logger.info({ count: messages.length }, '📋 Address change emails queued');
}

interface StaffAssignmentEmailData {
	firstName: string;
	lastName: string;
	email: string;
	event: NotifiedEvent;
	roleName: string;
}

function generateStaffAssignmentTextTemplate({ firstName, event, roleName }: StaffAssignmentEmailData, url: string): string {
	return `
${[event.title, event.dates].filter(Boolean).join('\n')}

Bonjour ${firstName},

Vous êtes dans l’équipe de cet événement. Votre rôle : ${roleName}.

VOIR L’ÉVÉNEMENT :
${url}

---
Ceci est une notification automatique de Germinal.
	`.trim();
}

function generateStaffAssignmentHtmlTemplate({ firstName, event, roleName }: StaffAssignmentEmailData, url: string): string {
	return teamEmailHtml({
		title: event.title,
		heading: event.title,
		subheading: event.dates || 'Portail staff de Germinal',
		before: `
    <p style="margin: 0 0 16px 0; font-size: 16px;">Bonjour ${escapeHtml(firstName)},</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">Vous êtes dans l’équipe de cet événement. Votre rôle : <strong>${escapeHtml(roleName)}</strong>.</p>`,
		button: 'Voir l’événement',
		url,
	});
}

export async function sendStaffAssignmentEmail(data: StaffAssignmentEmailData): Promise<void> {
	const eventUrl = staffLink(`/staff/events/${data.event.id}`);

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.email,
			eventTitle: data.event.title,
			eventUrl,
		}, '📧 Brevo not configured - staff assignment email would have been sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: 'staff_assignment',
		recipient: data.email,
		subject: `Vous êtes dans l’équipe : ${data.event.title}`,
		textBody: generateStaffAssignmentTextTemplate(data, eventUrl),
		htmlBody: generateStaffAssignmentHtmlTemplate(data, eventUrl),
		metadata: {
			staffEmail: data.email,
			staffName: `${data.firstName} ${data.lastName}`,
			eventTitle: data.event.title,
		},
	});
	logger.info({ to: data.email }, '📋 Staff assignment email queued');
}

interface TaskAssignmentEmailData {
	firstName: string;
	lastName: string;
	email: string;
	event: NotifiedEvent;
	taskTitle: string;
	/** « vendredi 25 décembre 2026 à 14:00 » */
	deadline: string | null;
}

function generateTaskAssignmentTextTemplate(data: TaskAssignmentEmailData, url: string): string {
	return `
Nouvelle tâche
${[data.event.title, data.event.dates].filter(Boolean).join(', ')}

Bonjour ${data.firstName},

Cette tâche vous est confiée :

${data.taskTitle}${data.deadline ? `\nÀ faire pour le ${data.deadline}` : ''}

VOIR MES TÂCHES :
${url}

---
Ceci est une notification automatique de Germinal.
	`.trim();
}

function generateTaskAssignmentHtmlTemplate(data: TaskAssignmentEmailData, url: string): string {
	return teamEmailHtml({
		title: 'Nouvelle tâche',
		heading: 'Nouvelle tâche',
		subheading: [data.event.title, data.event.dates].filter(Boolean).join(', '),
		before: `
    <p style="margin: 0 0 16px 0; font-size: 16px;">Bonjour ${escapeHtml(data.firstName)},</p>
    <p style="margin: 0 0 16px 0; font-size: 16px;">Cette tâche vous est confiée :</p>

    <div style="background-color: #f8f9fa; border-radius: 6px; padding: 16px; margin: 0 0 16px 0;">
      <p style="margin: 0; font-size: 16px; font-weight: 600;">${escapeHtml(data.taskTitle)}</p>
      ${data.deadline ? `<p style="margin: 8px 0 0 0; font-size: 14px; color: #6c757d;">À faire pour le ${data.deadline}</p>` : ''}
    </div>`,
		button: 'Voir mes tâches',
		url,
	});
}

export async function sendTaskAssignmentEmail(data: TaskAssignmentEmailData): Promise<void> {
	const tasksUrl = staffLink('/staff/taches');

	if (!isBrevoConfigured()) {
		logger.info({
			to: data.email,
			taskTitle: data.taskTitle,
			tasksUrl,
		}, '📧 Brevo not configured - task assignment email would have been sent');
		return;
	}

	const { queueEmail } = await import('../jobs/process-email-queue');
	await queueEmail({
		type: 'task_assignment',
		recipient: data.email,
		subject: `Nouvelle tâche : ${data.taskTitle}`,
		textBody: generateTaskAssignmentTextTemplate(data, tasksUrl),
		htmlBody: generateTaskAssignmentHtmlTemplate(data, tasksUrl),
		metadata: {
			staffEmail: data.email,
			staffName: `${data.firstName} ${data.lastName}`,
			taskTitle: data.taskTitle,
			eventTitle: data.event.title,
		},
	});
	logger.info({ to: data.email }, '📋 Task assignment email queued');
}

// ============================================
// THE TEST OF A NEW SENDER
// ============================================

/**
 * Sent from an address of « Adresse expéditeur » before it is kept, and at once rather than by
 * the queue: the answer says whether emails can leave from it. False when it did not leave.
 */
export async function sendSenderTestEmail({ recipient, sender }: { recipient: string; sender: string }): Promise<boolean> {
	if (!isBrevoConfigured()) {
		logger.warn({ sender }, '📧 Brevo not configured - the sender test email did not leave');
		return false;
	}
	const text = `Cet email de test est parti de ${sender}. S’il vous est parvenu, les emails de Germinal peuvent partir de cette adresse.`;
	try {
		await sendBrevoEmail(env.BREVO_API_KEY, {
			sender: { email: sender, name: env.SMTP_FROM_NAME },
			to: [{ email: recipient }],
			replyTo: { email: env.CONTACT_EMAIL, name: env.SMTP_FROM_NAME },
			subject: 'Germinal : email de test',
			textContent: text,
			htmlContent: `<!DOCTYPE html><html lang="fr"><body style="font-family: sans-serif;"><p>${escapeHtml(text)}</p></body></html>`,
		});
		return true;
	} catch (error) {
		logger.error({ err: error, sender }, '❌ Failed to send the sender test email');
		return false;
	}
}
