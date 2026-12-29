/**
 * How long a message stays, how many there are, and where: never over what it talks about.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Toaster from '../../src/lib/components/toast/Toaster.svelte';
import type { ToastState } from '../../src/lib/components/toast/state.svelte.ts';
import PageWithBar from './PageWithBar.svelte';
import WithToaster from './WithToaster.svelte';
import WithToasts from './WithToasts.svelte';
import HandsToast from './HandsToast.svelte';
import { arriveAt, changePage } from './app-navigation.ts';
import { settle } from './app-navigating.svelte.ts';
import { toastsShown } from './toasts.ts';

let toast: ToastState;
const draw = () => render(WithToasts, { component: HandsToast, give: (given: ToastState) => (toast = given) });
const after = async (ms: number) => {
	vi.advanceTimersByTime(ms);
	await tick();
};
const shown = async () => {
	await tick();
	return toastsShown();
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('how long a message stays', () => {
	it('an error until it is closed, a success and an information 4 seconds', async () => {
		draw();
		toast.error('Erreur', 'Refusé');
		toast.success('Succès', 'Enregistré');
		toast.info('Info', 'La liste a changé');

		await after(3999);
		expect(toastsShown()).toEqual(['Refusé', 'Enregistré', 'La liste a changé']);
		await after(1);
		expect(toastsShown()).toEqual(['Refusé']);
		await after(3_600_000);
		expect(toastsShown()).toEqual(['Refusé']);
	});

	it('a warning its own time, and a success that offers something to do as long as it asks', async () => {
		draw();
		toast.warning('Attention', 'Le SMS n’est pas parti', 12_000);
		toast.success('Fermé', 'Le dîner', 10_000, { label: 'Rouvrir', run: () => {} });
		toast.success('Succès', 'Enregistré', 8000);

		await after(4000);
		expect(toastsShown()).toEqual(['Le SMS n’est pas parti', 'Le dîner']);
		await after(6000);
		expect(toastsShown()).toEqual(['Le SMS n’est pas parti']);
		await after(2000);
		expect(toastsShown()).toEqual([]);
	});
});

describe('how many there are', () => {
	it('the same error twice shows once, with what it offers now', async () => {
		draw();
		const first = vi.fn();
		const second = vi.fn();
		toast.error('Erreur', 'Refusé', { label: 'Annuler', run: first });
		toast.error('Erreur', 'Refusé', { label: 'Annuler', run: second });

		expect(await shown()).toEqual(['Refusé']);
		(toast.toasts[0].action as { run: () => void }).run();
		expect(second).toHaveBeenCalled();
		expect(first).not.toHaveBeenCalled();
	});

	it('four at most: the oldest success leaves first, and an error last', async () => {
		draw();
		toast.error('Erreur', 'e1');
		toast.success('Succès', 's1');
		toast.success('Succès', 's2');
		toast.warning('Attention', 'w1');

		toast.error('Erreur', 'e2');
		expect(await shown()).toEqual(['e1', 's2', 'w1', 'e2']);
		toast.error('Erreur', 'e3');
		expect(await shown()).toEqual(['e1', 'w1', 'e2', 'e3']);
		toast.error('Erreur', 'e4');
		expect(await shown()).toEqual(['e1', 'e2', 'e3', 'e4']);
		toast.error('Erreur', 'e5');
		expect(await shown()).toEqual(['e2', 'e3', 'e4', 'e5']);
	});
});

describe('a change of page', () => {
	beforeEach(() => {
		Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
		render(WithToaster, { component: HandsToast, give: (given: ToastState) => (toast = given) });
	});
	const said = () => toast.toasts.map((t) => t.message);
	const open = (path: string) => {
		changePage(path);
		return () => {
			arriveAt(path);
			settle();
		};
	};

	it('takes away the errors of the page that is left, not the other messages', async () => {
		toast.error('Erreur', 'Refusé ici');
		toast.warning('Attention', 'Toujours vrai', 12_000);
		await after(100);

		open('/admin/team')();
		expect(said()).toEqual(['Toujours vrai']);
	});

	it('keeps an error said in the same breath as the move, or while it goes', async () => {
		toast.error('Erreur', 'Refusé ici');
		await after(100);
		toast.error('Erreur', 'Le billet n’est pas parti');
		const arrive = open('/admin/reservations/r1');
		toast.error('Erreur', 'La page est incomplète');
		await after(100);

		arrive();
		expect(said()).toEqual(['Le billet n’est pas parti', 'La page est incomplète']);
	});

	it('is not a filter or a search written in the address', async () => {
		toast.error('Erreur', 'Refusé ici');
		await after(100);

		open(`${location.pathname}?q=anna`)();
		expect(said()).toEqual(['Refusé ici']);
	});
});

describe('the place of the messages', () => {
	/** What each bar measures, and the observers that the browser would tell. */
	let top = 0;
	let height = 0;
	let resized: (() => void)[] = [];

	beforeEach(() => {
		resized = [];
		vi.stubGlobal(
			'ResizeObserver',
			class {
				constructor(tell: () => void) {
					resized.push(tell);
				}
				observe() {}
				disconnect() {}
			},
		);
		vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, height }) as DOMRect);
		window.innerHeight = 800;
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('is above a bar while it is on screen, follows its height, and comes back down', async () => {
		render(WithToasts, { component: Toaster, bottomOffset: '5rem' });
		const stack = screen.getByRole('status').parentElement!;
		expect(stack.style.bottom).toBe('');

		[top, height] = [700, 84];
		const page = render(PageWithBar, { shown: true });
		await tick();
		expect(stack.style.bottom).toBe('calc(100px + 0.5rem)');

		// It lists what was refused: it grows upwards.
		[top, height] = [640, 144];
		resized.forEach((tell) => tell());
		await tick();
		expect(stack.style.bottom).toBe('calc(160px + 0.5rem)');

		await page.rerender({ shown: false });
		expect(stack.style.bottom).toBe('');
	});

	it('takes the place back when the page is left with its bar', async () => {
		render(WithToasts, { component: Toaster });
		const stack = screen.getByRole('status').parentElement!;
		[top, height] = [700, 84];
		const page = render(PageWithBar, { shown: true });
		await tick();
		page.unmount();
		await tick();
		expect(stack.style.bottom).toBe('');
	});

	it('is not moved by a bar scrolled away, and follows one that the scroll brings down', async () => {
		render(WithToasts, { component: Toaster });
		const stack = screen.getByRole('status').parentElement!;
		[top, height] = [-500, 84];
		render(PageWithBar, { shown: true });
		await tick();
		expect(stack.style.bottom).toBe('');

		top = 700;
		await fireEvent.scroll(window);
		expect(stack.style.bottom).toBe('calc(100px + 0.5rem)');
	});

	it('at the door, an error is under the header, the newest first, and the rest stays at the bottom', async () => {
		render(WithToaster, { component: HandsToast, errorsAtTop: true, give: (given: ToastState) => (toast = given) });
		toast.error('Erreur', 'La première');
		toast.success('Succès', 'Entrée enregistrée');
		toast.error('Erreur', 'La seconde');
		await tick();

		const errors = screen.getByRole('alert');
		expect(errors).toHaveClass('fixed', 'top-[calc(4rem+env(safe-area-inset-top))]', 'max-h-40', 'overflow-y-auto');
		expect([...errors.querySelectorAll('p:first-child + p')].map((p) => p.textContent)).toEqual(['La seconde', 'La première']);
		expect(screen.getByRole('status').parentElement).toHaveClass('bottom-[var(--toasts-bottom)]');
		expect(screen.getByRole('status').parentElement).not.toContainElement(errors);
	});
});
