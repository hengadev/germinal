/**
 * Format amount in cents to currency string
 * Example: formatCurrency(2500, 'EUR') => '€25.00'
 *
 * Accepts an optional BCP 47 locale (e.g. the Guest's active site locale) so
 * number-formatting conventions (decimal separator, symbol placement, etc.)
 * match the viewer's language. Defaults to 'en-US' for callers that have no
 * notion of an active locale (server-side emails, exports, admin back office).
 */
export function formatCurrency(
	amountInCents: number,
	currency: string,
	locale: string = 'en-US'
): string {
	const amount = amountInCents / 100;

	const formatter = new Intl.NumberFormat(locale, {
		style: 'currency',
		currency: currency.toUpperCase(),
	});

	return formatter.format(amount);
}

/**
 * Format only the numeric portion of a currency amount (no symbol), using the
 * given locale's number-formatting conventions (decimal/thousands separators).
 * Example: formatCurrencyAmount(123455, 'fr') => '1\u202F234,55'
 *
 * Trailing zero decimals are dropped so whole amounts stay compact
 * (2500 => '25') — pairs with getCurrencySymbol() for split symbol/amount
 * typography.
 */
export function formatCurrencyAmount(
	amountInCents: number,
	locale: string = 'en-US'
): string {
	return new Intl.NumberFormat(locale, {
		minimumFractionDigits: 0,
		maximumFractionDigits: 2
	}).format(amountInCents / 100);
}

/**
 * Extract the currency symbol (e.g. '€', '$') as rendered by the given
 * locale. Falls back to the raw currency code when Intl rejects it.
 * Example: getCurrencySymbol('EUR', 'en') => '€'
 */
export function getCurrencySymbol(
	currency: string,
	locale: string = 'en-US'
): string {
	try {
		return (0)
			.toLocaleString(locale, {
				style: 'currency',
				currency: currency.toUpperCase(),
				minimumFractionDigits: 0,
				maximumFractionDigits: 0
			})
			.replace(/[\d\s,.]/g, '')
			.trim();
	} catch {
		return currency;
	}
}

/** Said under a field, and by the server, when what is written is not an amount. */
export const AMOUNT_REFUSAL = 'Écrivez un montant, par exemple 72,50.';

// « 72 », « 72,5 », « 72.50 », « 1 200,50 € ». Thousands go by groups of three, apart by a
// space of any kind (Intl writes a narrow one). Two decimals at most.
const WRITTEN_AMOUNT = /^(\d{1,3}(?:\s\d{3})+|\d+)(?:[.,](\d{0,2}))?(?:\s*€)?$/;

/**
 * Parse an amount as written to cents, the whole text or nothing.
 * Example: parseCurrency('1 200,50 €') => 120050
 */
export function parseCurrency(amountString: string): number {
	const match = WRITTEN_AMOUNT.exec(amountString.trim());
	const cents = match ? Number(match[1].replace(/\s/g, '')) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : NaN;
	if (!Number.isSafeInteger(cents)) {
		throw new Error('Invalid amount');
	}
	return cents;
}

/** A form's amount field, parsed or refused (issue 041). */
export type ParsedAmount = { cents: number } | { error: 'blank' | 'invalid' };

/**
 * Parse an amount typed in a form (major units, comma or point) into
 * cents. Shared by the admin and Staff money actions.
 */
export function parseAmountInput(raw: FormDataEntryValue | null): ParsedAmount {
	if (typeof raw !== 'string' || raw.trim() === '') return { error: 'blank' };
	try {
		return { cents: parseCurrency(raw) };
	} catch {
		return { error: 'invalid' };
	}
}

/** What an amount field holds, in major units: null when empty, NaN when
 * what is written is not an amount. */
export function readAmount(text: string): number | null {
	const parsed = parseAmountInput(text);
	if ('cents' in parsed) return parsed.cents / 100;
	return parsed.error === 'blank' ? null : NaN;
}

/** An amount in major units as written in a field: 72 => « 72 », 72.5 => « 72,50 ». */
export function writeAmount(amount: number | null): string {
	if (amount === null || !Number.isFinite(amount)) return '';
	return (Number.isInteger(amount) ? String(amount) : amount.toFixed(2)).replace('.', ',');
}

/**
 * Validate currency code (ISO 4217)
 */
export function isValidCurrency(currency: string): boolean {
	const validCurrencies = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD'];
	return validCurrencies.includes(currency.toUpperCase());
}

/**
 * Currencies an Event can be priced in (issue 042). One per Event: its
 * Service prices, the fixed Deposit, fixed-amount Coupons and Stripe
 * Checkout all use it.
 */
export const EVENT_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'] as const;
export type EventCurrency = (typeof EVENT_CURRENCIES)[number];

/** The currency a new Event starts with, and that of migrated Events. */
export const DEFAULT_EVENT_CURRENCY: EventCurrency = 'EUR';

/** The upper-cased Event currency, or null when it is not one of
 * {@link EVENT_CURRENCIES}. */
export function parseEventCurrency(value: unknown): EventCurrency | null {
	if (typeof value !== 'string') return null;
	const code = value.trim().toUpperCase();
	return (EVENT_CURRENCIES as readonly string[]).includes(code) ? (code as EventCurrency) : null;
}
