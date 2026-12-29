import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ForgotPage from '../../src/routes/(auth)/forgot-password/+page.svelte';
import { answerWith } from './app-forms.ts';

const SENT = 'Si un compte existe avec cette adresse, un email vient de partir.';
const email = () => screen.getByLabelText<HTMLInputElement>('Adresse email');
const place = () => screen.getByRole('status');
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Recevoir un lien' }));

describe('« Mot de passe oublié »', () => {
	it('answers at a place kept for it from the start', async () => {
		const { rerender } = render(ForgotPage, { form: null });
		const kept = place();
		expect(kept).toHaveTextContent('');
		expect(kept).toHaveClass('min-h-10');
		await rerender({ form: { sent: SENT } });
		expect(place()).toBe(kept);
		expect(kept).toHaveTextContent(SENT);
	});

	it('refuses an address under its field, and keeps it', async () => {
		render(ForgotPage, { form: null });
		await fireEvent.input(email(), { target: { value: 'nina.essai' } });
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Cette adresse n’est pas valide.', field: 'email' } });
		await send();
		await waitFor(() => expect(email()).toHaveAccessibleDescription('Cette adresse n’est pas valide.'));
		expect(email()).toHaveValue('nina.essai');
		expect(email()).toHaveFocus();
	});

	it('says that there were too many tries in place of the last answer', async () => {
		render(ForgotPage, { form: { sent: SENT } });
		answerWith({ type: 'failure', status: 429, location: '/', data: { error: 'Trop de demandes. Réessayez dans 12 minutes.' } });
		await send();
		await waitFor(() => expect(place()).toHaveTextContent('Trop de demandes. Réessayez dans 12 minutes.'));
		expect(place()).not.toHaveTextContent(SENT);
	});

	it('says the reason without JavaScript too', () => {
		render(ForgotPage, { form: { error: 'Trop de demandes. Réessayez dans 12 minutes.' } });
		expect(place()).toHaveTextContent('Trop de demandes.');
	});
});
