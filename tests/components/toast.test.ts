import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Toaster from '../../src/lib/components/toast/Toaster.svelte';
import AsksForToast from './AsksForToast.svelte';
import PageOfTests from './PageOfTests.svelte';
import WithToaster from './WithToaster.svelte';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

/** Counts the calls, and stops a loop that would never give the hand back. */
function counter() {
	const ask = vi.fn(() => {
		if (ask.mock.calls.length > 5) throw new Error('the effect runs again because of its own toast');
	});
	return ask;
}

// Asking for a toast changes the list of toasts. An effect that did it depended
// on that list, ran again, and the page stopped answering for good.
describe('a toast asked for by an effect', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('is shown once, and does not run the effect again', async () => {
		const onask = counter();
		render(WithToasts, { component: AsksForToast, said: 'Rôle « Accueil » créé', onask });
		await tick();

		expect(onask).toHaveBeenCalledTimes(1);
		expect(toastsShown()).toEqual(['Rôle « Accueil » créé']);
	});

	it('leaves after 4 seconds, and is not asked for again', async () => {
		const onask = counter();
		render(WithToasts, { component: AsksForToast, said: 'Rôle « Accueil » créé', onask });
		await tick();
		vi.advanceTimersByTime(4000);
		await tick();

		expect(toastsShown()).toEqual([]);
		expect(onask).toHaveBeenCalledTimes(1);
	});

	it('is asked for again when there is something new to say', async () => {
		const onask = counter();
		const { rerender } = render(WithToasts, { component: AsksForToast, said: 'Rôle « Accueil » créé', onask });
		await tick();
		await rerender({ said: 'Rôle « Accueil » archivé' });

		expect(onask).toHaveBeenCalledTimes(2);
		expect(toastsShown()).toEqual(['Rôle « Accueil » créé', 'Rôle « Accueil » archivé']);
	});
});

describe('the place of the toasts', () => {
	it('is known to screen readers before the first one, which is then read aloud', () => {
		render(WithToasts, { component: Toaster });

		expect(screen.getByRole('status').textContent).toBe('');
		expect(screen.getByRole('alert').textContent).toBe('');
	});

	it('can be above the bottom bar of a phone', () => {
		render(WithToasts, { component: Toaster, bottomOffset: '5rem' });

		const stack = screen.getByRole('status').parentElement!;
		expect(stack.style.getPropertyValue('--toasts-bottom')).toBe('5rem');
		expect(stack).toHaveClass('bottom-[var(--toasts-bottom)]', 'lg:bottom-4');
	});
});

describe('the stack', () => {
	const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
	/** What is said, from the bottom up: the place counts, not the area. */
	const stack = () =>
		[...document.querySelectorAll<HTMLElement>('[role="status"] > *, [role="alert"] > *')]
			.sort((a, b) => Number(a.style.order) - Number(b.style.order))
			.map((toast) => toast.querySelector('p')!.textContent);

	beforeEach(() => {
		// The browser of the tests moves nothing: a message that leaves is gone at once.
		Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
		render(WithToaster, { component: PageOfTests });
	});

	it('holds the messages in the order they came, whichever area reads them', async () => {
		await press('Enregistrer');
		await press('Refuser');
		await press('Enregistrer');
		expect(stack()).toEqual(['Enregistré', 'Refusé', 'Enregistré']);
	});

	it('keeps the others where they are when one is closed with « Fermer »', async () => {
		await press('Enregistrer');
		await press('Refuser');
		await press('Enregistrer');
		await fireEvent.click(screen.getAllByRole('button', { name: 'Fermer' })[0]);
		await waitFor(() => expect(stack()).toEqual(['Refusé', 'Enregistré']));
	});
});
