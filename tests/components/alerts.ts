import { screen } from '@testing-library/svelte';

/** What the alerts on screen say, without the places that wait for a sentence. */
export const alertsShown = () => screen.queryAllByRole('alert').map((place) => place.textContent!.trim()).filter(Boolean);
