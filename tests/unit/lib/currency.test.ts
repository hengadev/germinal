import { describe, it, expect } from 'vitest';
import {
	formatCurrency,
	formatCurrencyAmount,
	getCurrencySymbol,
	parseCurrency,
	parseAmountInput,
	readAmount,
	writeAmount,
	isValidCurrency
} from '../../../src/lib/utils/currency';

describe('formatCurrency', () => {
	it('formats with English conventions by default', () => {
		expect(formatCurrency(2500, 'EUR')).toBe('€25.00');
	});

	it('formats with French conventions when given a French locale', () => {
		// French: comma decimal separator, symbol after the amount
		expect(formatCurrency(2500, 'EUR', 'fr')).toBe('25,00\u00A0€');
	});

	it('respects decimal separator convention per locale', () => {
		expect(formatCurrency(123455, 'EUR', 'en')).toMatch(/^€1,234\.55$/);
		expect(formatCurrency(123455, 'EUR', 'fr')).toMatch(/^1[\s\u00A0\u202F]234,55\u00A0€$/);
	});
});

describe('formatCurrencyAmount', () => {
	it('drops trailing zero decimals so whole amounts stay compact', () => {
		expect(formatCurrencyAmount(2500, 'en')).toBe('25');
		expect(formatCurrencyAmount(2500, 'fr')).toBe('25');
	});

	it('keeps significant decimals with the locale decimal separator', () => {
		expect(formatCurrencyAmount(2550, 'en')).toBe('25.5');
		expect(formatCurrencyAmount(2550, 'fr')).toBe('25,5');
	});

	it('groups thousands per locale convention', () => {
		expect(formatCurrencyAmount(123455, 'en')).toBe('1,234.55');
		// French grouping uses a (narrow) no-break space
		expect(formatCurrencyAmount(123455, 'fr')).toMatch(/^1[\s\u00A0\u202F]234,55$/);
	});
});

describe('getCurrencySymbol', () => {
	it('extracts the euro symbol in both locales', () => {
		expect(getCurrencySymbol('EUR', 'en')).toBe('€');
		expect(getCurrencySymbol('EUR', 'fr')).toBe('€');
	});

	it('extracts the dollar symbol per locale convention', () => {
		expect(getCurrencySymbol('USD', 'en')).toBe('$');
		// French disambiguates dollars: Intl renders USD as '$US' in fr
		expect(getCurrencySymbol('USD', 'fr')).toBe('$US');
	});

	it('falls back to the raw code for unknown currencies', () => {
		expect(getCurrencySymbol('XYZ', 'en')).toBe('XYZ');
	});
});

describe('parseCurrency', () => {
	it('parses a decimal string to cents', () => {
		expect(parseCurrency('25.00')).toBe(2500);
	});

	it('throws on invalid input', () => {
		expect(() => parseCurrency('abc')).toThrow('Invalid amount');
	});
});

describe('isValidCurrency', () => {
	it('accepts supported ISO 4217 codes case-insensitively', () => {
		expect(isValidCurrency('EUR')).toBe(true);
		expect(isValidCurrency('eur')).toBe(true);
		expect(isValidCurrency('XYZ')).toBe(false);
	});
});

describe('Event currency (issue 042)', () => {
	it('offers EUR, USD, GBP and CHF, EUR by default', async () => {
		const { EVENT_CURRENCIES, DEFAULT_EVENT_CURRENCY } = await import('../../../src/lib/utils/currency');
		expect(EVENT_CURRENCIES).toEqual(['EUR', 'USD', 'GBP', 'CHF']);
		expect(DEFAULT_EVENT_CURRENCY).toBe('EUR');
	});

	it('parses a listed currency in any case, and nothing else', async () => {
		const { parseEventCurrency } = await import('../../../src/lib/utils/currency');
		expect(parseEventCurrency('usd')).toBe('USD');
		expect(parseEventCurrency(' CHF ')).toBe('CHF');
		expect(parseEventCurrency('JPY')).toBeNull();
		expect(parseEventCurrency('')).toBeNull();
		expect(parseEventCurrency(null)).toBeNull();
	});
});

describe('an amount typed in a form', () => {
	it.each([
		['72,50', 7250],
		['72.50', 7250],
		['72,5', 7250],
		['72,', 7200],
		['72', 7200],
		['0', 0],
		['1 200', 120000],
		['1 200,50 €', 120050],
		// As Intl writes it in French: a narrow space, then a no-break one.
		['1\u202f200,50\u00a0€', 120050],
		['  85,50  ', 8550],
		['0,07', 7],
		['1234567,89', 123456789],
	])('reads « %s »', (written, cents) => {
		expect(parseAmountInput(written)).toEqual({ cents });
		expect(readAmount(written)).toBe(cents / 100);
	});

	it.each(['12abc', '1.2.3', '-5', '12,505', '1,200.50', '1.200', '12 00', '1 2', ',50', '€', '€12', '1e3', 'douze', '99999999999999999999'])(
		'refuses « %s »',
		(written) => {
			expect(parseAmountInput(written)).toEqual({ error: 'invalid' });
			expect(readAmount(written)).toBeNaN();
		}
	);

	it('tells an empty field from a wrong one', () => {
		expect(parseAmountInput('   ')).toEqual({ error: 'blank' });
		expect(parseAmountInput(null)).toEqual({ error: 'blank' });
		expect(readAmount('')).toBeNull();
	});

	it('writes an amount back the French way', () => {
		expect([writeAmount(72), writeAmount(72.5), writeAmount(0.07), writeAmount(null), writeAmount(NaN)]).toEqual(['72', '72,50', '0,07', '', '']);
	});
});
