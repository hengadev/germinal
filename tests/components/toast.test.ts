import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Toaster from '../../src/lib/components/toast/Toaster.svelte';
import AsksForToast from './AsksForToast.svelte';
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

		expect(screen.getByRole('status').textContent?.trim()).toBe('');
	});

	it('can be above the bottom bar of a phone', () => {
		render(WithToasts, { component: Toaster, bottomOffset: '5rem' });

		expect(screen.getByRole('status')).toHaveStyle({ bottom: '5rem' });
	});
});
