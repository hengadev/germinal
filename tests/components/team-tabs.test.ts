/**
 * The open tab of « Équipe » is in the address, for a Back from a talent to find it.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Team from '../../src/routes/(admin)/admin/team/+page.svelte';
import { goto } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';

const draw = (address: string) => {
	vi.stubGlobal('fetch', async () => new Response('[]'));
	history.replaceState(null, '', address);
	const data = { talents: [], categories: [], staffRoles: [], textMessages: false, currentUserId: 'a1' };
	render(WithToasts, { component: Team, data, form: null } as never);
};
const open = () => screen.getByRole('tab', { selected: true }).textContent?.trim();

afterEach(() => {
	history.replaceState(null, '', '/');
	vi.unstubAllGlobals();
});

describe('the tabs of Équipe', () => {
	it.each([
		['/admin/team', 'Talents'],
		['/admin/team?onglet=roles', 'Rôles'],
		['/admin/team?onglet=xyz', 'Talents'],
	])('opens %s on « %s »', (address, name) => {
		draw(address);
		expect(open()).toBe(name);
	});

	it('writes the tab picked in the address, asking the server nothing', async () => {
		goto.mockImplementation(async (url) => history.replaceState(null, '', url));
		draw('/admin/team?q=nora');
		await fireEvent.click(screen.getByRole('tab', { name: 'Rôles' }));
		await tick();
		expect(location.search).toBe('?q=nora&onglet=roles');
		expect(goto.mock.calls.at(-1)?.[1]).toMatchObject({ shallow: true, replace: true });
	});
});
