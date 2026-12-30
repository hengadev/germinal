/** The order without dragging, the text of a photo that is not saved, and Paramètres. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from '../../src/routes/(admin)/admin/settings/+page.svelte';
import MediaUpload from '../../src/lib/components/MediaUpload.svelte';
import { MO } from '../../src/lib/utils/media-files.ts';
import { answerWith, received } from './app-forms.ts';
import { leaveFor } from './app-navigation.ts';
import { page } from './app-state.ts';
import { choose, FakeUpload, fakeUploads, file } from './fake-uploads.ts';
import WithToasts from './WithToasts.svelte';

const photo = (id: string, more: Record<string, unknown> = {}) => ({ id, type: 'image', url: `/${id}`, altFr: null, altEn: null, ...more });
const film = (id: string) => ({ ...photo(id), type: 'video' });

const openField = (props: Record<string, unknown> = {}) =>
	render(WithToasts, {
		component: MediaUpload,
		mode: 'multiple',
		entityType: 'event',
		onUpload: vi.fn(),
		onRemove: vi.fn(),
		...props,
	} as never);
const openSettings = (settings: Record<string, unknown> | null, spotlightTitle: string | null = null) =>
	render(WithToasts, {
		component: SettingsPage,
		data: { settings, spotlightTitle, maintenanceForcedByEnv: false, defaultSender: 'a@b.fr', contactEmail: 'a@b.fr' },
	} as never);

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const inputs = () => document.querySelectorAll('input[type="file"]');

beforeEach(() => {
	fakeUploads();
	received.length = 0;
	answerWith({ type: 'success', location: '/', status: 200, data: { success: true } });
	page.data = { mediaLimits: { photo: 10 * MO, video: 50 * MO } };
});
afterEach(() => {
	page.data = {};
	vi.unstubAllGlobals();
});

describe('the order without dragging', () => {
	it('moves a photo, keeps the keyboard on it and says its new place', async () => {
		const onReorder = vi.fn();
		openField({ existingMedia: [photo('a'), photo('b'), photo('c')], coverId: 'c', onReorder });
		expect(screen.getByText('Changez l’ordre avec « Avancer » et « Reculer », ou en glissant à la souris.')).toBeVisible();

		const later = button('Reculer la photo 1 sur 3');
		await fireEvent.click(later);
		expect(onReorder).toHaveBeenLastCalledWith(['b', 'a', 'c']);
		await waitFor(() => expect(later).toHaveFocus());
		expect(screen.getByText('Photo 2 sur 3')).toBeInTheDocument();
		expect(later).toHaveAccessibleName('Reculer la photo 2 sur 3');

		await fireEvent.click(later);
		expect(screen.getByText('Photo 3 sur 3')).toBeInTheDocument();
		expect(later).toHaveAttribute('aria-disabled', 'true');
		await fireEvent.click(later);
		expect(onReorder).toHaveBeenCalledTimes(2);

		await fireEvent.click(button('Avancer la photo 2 sur 3'));
		expect(screen.getByText('Photo 1 sur 3, couverture')).toBeInTheDocument();
		expect(button('Supprimer la photo 1')).toBeVisible();
	});

	it('speaks of videos where there are videos, and draws them as such', async () => {
		openField({ accept: 'video/*', existingMedia: [film('v'), film('w')], onReorder: vi.fn() });
		expect(document.querySelector('video')).toHaveAttribute('preload', 'metadata');
		expect(document.querySelector('img')).toBeNull();
		expect(screen.getByText('Cliquer ou glisser des vidéos')).toBeVisible();
		expect(button('Supprimer la vidéo 2')).toBeVisible();
		await fireEvent.click(button('Avancer la vidéo 2 sur 2'));
		expect(screen.getByText('Vidéo 1 sur 2')).toBeInTheDocument();
	});
});

describe('the text of a photo', () => {
	const french = () => screen.getByLabelText<HTMLInputElement>('Description de la photo, lue aux personnes aveugles');
	async function write(value: string) {
		await fireEvent.input(french(), { target: { value } });
		await fireEvent.change(french());
	}
	const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

	it.each([
		['no answer', () => Promise.reject(new TypeError('Failed to fetch')), 'Pas de réponse du serveur. Votre texte est toujours là : réessayez.'],
		['a refusal', () => Promise.resolve(reply(400, { message: 'Texte trop long.' })), 'Texte trop long.'],
		['an ended session', () => Promise.resolve(reply(401, {})), /Votre session est terminée/],
	])('stays in its field after %s, and is sent again', async (_, answer, said) => {
		const server = vi.fn<typeof fetch>(answer);
		vi.stubGlobal('fetch', server);
		const onAltChange = vi.fn();
		openField({ existingMedia: [photo('a', { altFr: 'Avant' })], onAltChange });

		await write('Une table dressée');
		await waitFor(() => expect(screen.getByText(said)).toBeVisible());
		expect(french()).toHaveValue('Une table dressée');
		expect(screen.queryByText('Texte alternatif enregistré')).toBeNull();

		server.mockImplementation(async () => reply(200, { altEn: 'A laid table' }));
		await fireEvent.click(button(/Réessayer/));
		await waitFor(() => expect(screen.getByText('Texte alternatif enregistré')).toBeVisible());
		expect(screen.queryByRole('button', { name: /Réessayer/ })).toBeNull();
		expect(screen.getByLabelText('Description de la photo (anglais)')).toHaveValue('A laid table');
		expect(onAltChange).toHaveBeenLastCalledWith('a', { altFr: 'Une table dressée', altEn: 'A laid table' });
		expect(JSON.parse(String(server.mock.lastCall![1]!.body))).toEqual({ altFr: 'Une table dressée' });
	});
});

describe('the home page’s photo and video, in Paramètres', () => {
	const both = { heroImage: photo('p'), heroImageId: 'p', heroVideo: film('v'), heroVideoId: 'v' };

	it('says what visitors see now', () => {
		const first = openSettings(both, 'Braises');
		expect(screen.getAllByText('Pas affichée en ce moment : Braises est à la une.')).toHaveLength(2);
		first.unmount();
		openSettings(both);
		expect(screen.getByText('Pas affichée : la vidéo la remplace.')).toBeVisible();
		expect(button('Remplacer la photo')).toBeVisible();
		expect(button('Remplacer la vidéo')).toBeVisible();
	});

	it('writes the limits and speaks of a video for the video', () => {
		openSettings(null);
		expect(screen.getByText('Cliquer ou glisser une photo')).toBeVisible();
		expect(screen.getByText('Cliquer ou glisser une vidéo')).toBeVisible();
		expect(screen.getByText('MP4, WebM ou MOV · 50 Mo maximum')).toBeVisible();
	});

	it('asks before removing one', async () => {
		openSettings(both);
		await fireEvent.click(button('Supprimer la vidéo'));
		expect(received).toHaveLength(0);
		const asked = await screen.findByRole('dialog', { name: 'Supprimer la vidéo d’accueil ?' });
		await fireEvent.click(within(asked).getByRole('button', { name: 'Supprimer la vidéo' }));
		await waitFor(() => expect(screen.getByText('Vidéo d’accueil supprimée')).toBeVisible());
	});

	it('keeps a photo once it has arrived, asking before being left meanwhile', async () => {
		openSettings(null);
		await choose(inputs()[0], file('a.jpg'));
		await waitFor(() => expect(FakeUpload.sent).toHaveLength(1));
		expect(FakeUpload.sent[0].body.get('entityType')).toBe('site');
		expect(FakeUpload.sent[0].body.get('role')).toBe('hero_image');
		expect(leaveFor('/admin')).toBe(false);

		answerWith({ type: 'failure', status: 500, location: '/', data: { error: 'L’enregistrement n’a pas abouti.' } });
		FakeUpload.sent[0].arrive('m1');
		await waitFor(() => expect(screen.getByText('L’enregistrement n’a pas abouti.')).toBeVisible());
		expect(document.querySelector<HTMLInputElement>('[name="mediaId"]')!.value).toBe('m1');

		answerWith({ type: 'success', location: '/', status: 200, data: { success: true } });
		await fireEvent.click(button('Réessayer'));
		await waitFor(() => expect(screen.getByText('Photo d’accueil mise à jour')).toBeVisible());
		await tick();
		expect(leaveFor('/admin')).toBe(true);
	});
});
