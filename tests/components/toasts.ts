import { screen, within } from '@testing-library/svelte';

/** What the toasts on screen say, oldest first (see WithToasts.svelte). */
export const toastsShown = () =>
	within(screen.getByRole('list', { name: 'toasts' }))
		.queryAllByRole('listitem')
		.map((toast) => toast.textContent);
