/**
 * The box of a table says when it slides: the fade on the side where more is hidden, and a place
 * for the keyboard, only then.
 */
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SlidingBox from '../../src/lib/components/admin/SlidingBox.svelte';

const table = createRawSnippet(() => ({ render: () => '<table><tbody><tr><td>Alice</td></tr></tbody></table>' }));

function draw(content: number, room: number) {
	vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(content);
	vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(room);
	const { container } = render(SlidingBox, { label: 'Réservations', class: 'hidden lg:block', children: table });
	const box = container.querySelector('table')!.parentElement!;
	const fades = () => [...container.querySelectorAll<HTMLElement>('[data-fade]')].map((fade) => fade.dataset.fade);
	const slideTo = (left: number) => {
		box.scrollLeft = left;
		return fireEvent.scroll(box);
	};
	return { box, fades, slideTo };
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('a box that slides', () => {
	it('is reached by the keyboard, with a name, and fades where more is hidden', async () => {
		const { box, fades, slideTo } = draw(1100, 700);
		await vi.waitFor(() => expect(box).toHaveAttribute('tabindex', '0'));
		expect(box).toHaveAccessibleName('Réservations');
		expect(box).toHaveAttribute('role', 'region');
		expect(fades()).toEqual(['right']);
		await slideTo(200);
		expect(fades()).toEqual(['left', 'right']);
		// At the end, nothing covers the last column.
		await slideTo(400);
		expect(fades()).toEqual(['left']);
	});

	it('that holds all its table is neither a stop for the keyboard nor faded', () => {
		const { box, fades } = draw(700, 700);
		expect(box).not.toHaveAttribute('tabindex');
		expect(box).not.toHaveAttribute('role');
		expect(box).not.toHaveAttribute('aria-label');
		expect(fades()).toEqual([]);
		expect(box).toHaveClass('relative', 'overflow-x-auto');
	});
});
