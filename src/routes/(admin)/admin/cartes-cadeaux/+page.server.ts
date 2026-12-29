import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { issueGiftCardByHand, listGiftCards } from '#lib/server/services/gift-cards.ts';
import { formatGiftCardCode } from '#lib/utils/gift-card.ts';
import { oneOf } from '#lib/utils/one-of.ts';
import { AMOUNT_REFUSAL, parseAmountInput } from '#lib/utils/currency.ts';

const STATUSES = ['active', 'used_up', 'expired', 'cancelled', 'all'] as const;

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);
	const search = url.searchParams.get('search')?.trim() ?? '';
	const status = oneOf(url.searchParams.get('status'), STATUSES);
	const cards = await listGiftCards({ search, status: status || undefined });
	const issued = url.searchParams.get('issued') === '1';
	return { cards, search, status, issued };
};

export const actions: Actions = {
	// « Émettre une carte » : issue a card by hand and queue the card email.
	issue: async ({ locals, request }) => {
		requireAdmin(locals);
		const adminId = locals.user!.id;
		const form = await request.formData();
		// « 20,50 » as well as « 20.50 ».
		const parsed = parseAmountInput(form.get('amount'));
		const amount = 'cents' in parsed ? parsed.cents : NaN;
		const recipientFirstName = String(form.get('recipientFirstName') ?? '').trim();
		const recipientLastName = String(form.get('recipientLastName') ?? '').trim();
		const recipientEmail = String(form.get('recipientEmail') ?? '').trim();
		const message = String(form.get('message') ?? '').trim();
		const expiryParam = String(form.get('expiresAt') ?? '').trim();

		if (!Number.isFinite(amount) || amount <= 0)
			return fail(400, { issueError: 'error' in parsed && parsed.error === 'invalid' ? AMOUNT_REFUSAL : 'Montant invalide.', recipientFirstName, recipientLastName, recipientEmail, message, expiresAt: expiryParam });
		if (recipientFirstName === '' || recipientEmail === '')
			return fail(400, { issueError: 'Prénom et email du destinataire requis.', recipientFirstName, recipientLastName, recipientEmail, message, expiresAt: expiryParam });
		if (recipientFirstName.length > 100 || recipientLastName.length > 100)
			return fail(400, { issueError: 'Le prénom et le nom font au plus 100 caractères.', recipientFirstName, recipientLastName, recipientEmail, message, expiresAt: expiryParam });

		const issued = await issueGiftCardByHand(
			{ amount, expiryDay: expiryParam, recipientFirstName, recipientLastName, recipientEmail, message },
			adminId
		);
		if (!issued.ok)
			return fail(400, { issueError: issued.error, field: issued.field, recipientFirstName, recipientLastName, recipientEmail, message, expiresAt: expiryParam });

		return { success: true, issuedCode: formatGiftCardCode(issued.card.code) };
	}
};
