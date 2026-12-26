import { createRawSnippet, type Snippet } from 'svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PhoneField from '../../src/lib/components/ui/PhoneField.svelte';

/** The field in a form, as on every page. `sent` sees what leaves. */
function draw(props: { value?: string; forTexts?: boolean; children?: Snippet } = {}) {
	const form = document.body.appendChild(document.createElement('form'));
	const sent = vi.fn((event: Event) => event.preventDefault());
	form.addEventListener('submit', sent);
	render(PhoneField, { target: form, props: { id: 'phone', 'aria-label': 'Téléphone', value: '', ...props } });
	return { form, sent, field: screen.getByRole<HTMLInputElement>('textbox', { name: 'Téléphone' }) };
}

/** The reason on screen, without the spaces that only keep a number on one line. */
const reason = () => screen.queryByRole('alert')?.textContent?.replaceAll('\u00a0', ' ');
const WRONG = 'Numéro non valide. Exemples : 06 12 34 56 78, +44 7700 900123';

describe('PhoneField', () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it('says nothing while a number is typed, then why it is refused once the field is left', async () => {
		const { field } = draw();
		await fireEvent.input(field, { target: { value: '06 12' } });
		expect(reason()).toBeUndefined();

		await fireEvent.change(field);
		expect(reason()).toBe(WRONG);
		expect(field).toBeInvalid();
		expect(field).toHaveAccessibleDescription(/^Numéro non valide/);

		// From then on it follows what is typed.
		await fireEvent.input(field, { target: { value: '06 12 34 56 78' } });
		expect(reason()).toBeUndefined();
		expect(field).toBeValid();
	});

	it('keeps the form from leaving, writes the reason and puts the cursor back in the field', async () => {
		const { form, sent, field } = draw({ value: '12' });
		form.requestSubmit();
		await vi.waitFor(() => expect(reason()).toBe(WRONG));
		expect(field).toHaveFocus();
		expect(sent).not.toHaveBeenCalled();

		await fireEvent.input(field, { target: { value: '06.12.34.56.78' } });
		form.requestSubmit();
		expect(sent).toHaveBeenCalledOnce();
	});

	it('takes the place of the bubble of the browser', () => {
		const { field } = draw({ value: '12' });
		expect(field.dispatchEvent(new Event('invalid', { cancelable: true }))).toBe(false);
	});

	it('lets a form leave without a number', () => {
		const { form, sent } = draw();
		form.requestSubmit();
		expect(sent).toHaveBeenCalledOnce();
	});

	it('wants a mobile when a text is to leave for it', async () => {
		const { form, sent, field } = draw({ forTexts: true });
		form.requestSubmit();
		await vi.waitFor(() => expect(reason()).toBe('Il faut un numéro de mobile pour envoyer un SMS.'));

		await fireEvent.input(field, { target: { value: '01 42 68 53 00' } });
		expect(reason()).toBe('Un fixe ne reçoit pas de SMS : il faut un mobile.');
		form.requestSubmit();
		expect(sent).not.toHaveBeenCalled();
	});

	it('gives the place of the reason to what is written inside, as long as nothing is wrong', async () => {
		const children = createRawSnippet(() => ({ render: () => '<span>Le billet part à ce numéro.</span>' }));
		const { field } = draw({ value: '06 12 34 56 78', children });
		expect(field).toHaveAccessibleDescription('Le billet part à ce numéro.');

		await fireEvent.input(field, { target: { value: '06 12' } });
		await fireEvent.change(field);
		expect(field).toHaveAccessibleDescription(/^Numéro non valide\./);
		expect(screen.queryByText('Le billet part à ce numéro.')).toBeNull();
	});

	it('keeps the place of the reason while there is none, so that nothing moves when it comes', () => {
		const { field } = draw();
		const line = document.getElementById(field.getAttribute('aria-describedby')!)!;
		expect(line).toBeInTheDocument();
		expect(line).toHaveTextContent('');
		expect(line).toHaveClass('min-h-8');
	});
});
