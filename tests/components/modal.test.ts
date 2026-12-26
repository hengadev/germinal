/** The window of the admin: where the focus goes when it closes. */
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import Modal from '../../src/lib/components/ui/Modal.svelte';

const button = (label: string) => createRawSnippet(() => ({ render: () => `<button type="button">${label}</button>` }));
const inWindow = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

/** The button of the page that opens the window, focused as it is pressed. */
function opener() {
	const element = document.createElement('button');
	element.textContent = 'Enregistrer';
	document.body.append(element);
	element.focus();
	return element;
}

afterEach(() => {
	cleanup();
	document.body.replaceChildren();
});

describe('the focus, once a window closes', () => {
	it('goes back to the button that opened it', async () => {
		const save = opener();
		const { rerender } = render(Modal, { isOpen: true, children: button('Enregistrer quand même') });
		inWindow('Enregistrer quand même').focus();

		await rerender({ isOpen: false });
		expect(save).toHaveFocus();
	});

	it('is not left in the closed window when that button is disabled, as while it saves', async () => {
		const save = opener();
		const { rerender } = render(Modal, { isOpen: true, children: button('Enregistrer quand même') });
		inWindow('Enregistrer quand même').focus();

		save.disabled = true;
		await rerender({ isOpen: false });
		expect(document.body).toHaveFocus();
	});

	it('goes to the window below when the button pressed there is disabled, so that Escape closes that one', async () => {
		render(Modal, { isOpen: true, title: 'Le menu', children: button('Supprimer') });
		const remove = inWindow('Supprimer');
		remove.focus();
		const { rerender } = render(Modal, { isOpen: true, title: 'Supprimer ce menu ?', children: button('Oui') });
		inWindow('Oui').focus();

		remove.disabled = true;
		await rerender({ isOpen: false });
		expect(screen.getByRole('dialog', { name: 'Le menu' })).toHaveFocus();
	});
});
