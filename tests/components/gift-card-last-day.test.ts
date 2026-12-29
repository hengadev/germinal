/** The last day of a card, as its owner reads it: the day in Paris, whatever the clock it is read on. */
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import PrintedCard from '../../src/routes/(public)/carte-cadeau/imprimer/[id]/+page.svelte';
import { generateGiftCardHtmlTemplate, generateGiftCardTextTemplate } from '../../src/lib/server/services/email.ts';

// 22:30 UTC on a summer evening: already the next day in Paris.
const expiry = new Date('2028-06-01T22:30:00Z');
const card = { code: 'GERM-2222-AAAA', amount: 5000, message: null, recipientName: null };
const says = /Valable jusqu'au 2\sjuin\s2028\./;

describe('a card that ends late in the evening, UTC', () => {
	it('ends the next day in the email, in text and in HTML', () => {
		const data = { ...card, recipientEmail: 'ines@example.com', expiry };
		expect(generateGiftCardTextTemplate(data)).toMatch(says);
		expect(generateGiftCardHtmlTemplate(data)).toMatch(says);
	});

	it('ends the next day on the printable card', () => {
		render(PrintedCard, { data: { card: { ...card, expiresAt: expiry } } as never });
		expect(screen.getByText(says)).toBeInTheDocument();
	});
});
