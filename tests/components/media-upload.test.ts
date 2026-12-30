/** A photo chosen is a photo kept: what the forms show while it travels, and when it cannot go. */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewTalent from '../../src/routes/(admin)/admin/talents/new/+page.svelte';
import TalentPage from '../../src/routes/(admin)/admin/talents/[id]/+page.svelte';
import MediaUpload from '../../src/lib/components/MediaUpload.svelte';
import { MO } from '../../src/lib/utils/media-files.ts';
import { answerWith, received } from './app-forms.ts';
import { leaveFor } from './app-navigation.ts';
import { page } from './app-state.ts';
import { choose, FakeUpload, fakeUploads, file } from './fake-uploads.ts';
import WithToasts from './WithToasts.svelte';

const data = { englishAuto: false, categories: [] };
const openNew = () => render(WithToasts, { component: NewTalent, data: { ...data }, form: null } as never);
const openTalent = (profileMedia: unknown = null) =>
	render(WithToasts, {
		component: TalentPage,
		data: { ...data, talent: { id: 't1', firstName: 'Ana', lastName: 'Diaz', profileMedia, published: false } },
		form: null,
	} as never);
const openField = (props: Record<string, unknown> = {}) =>
	render(WithToasts, {
		component: MediaUpload,
		mode: 'multiple',
		entityType: 'event',
		onUpload: vi.fn(),
		onRemove: vi.fn(),
		...props,
	} as never);

const input = () => document.querySelector('input[type="file"]')!;
const value = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value;
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const started = async (count = 1) => waitFor(() => expect(FakeUpload.sent).toHaveLength(count));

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

describe.each([
	['a new Talent', openNew, 'Ajouter le talent', 'profileMediaId'],
	['a Talent', () => openTalent(), 'Mettre à jour le talent', 'newMediaId'],
])('the form of %s', (_, open, name, field) => {
	it('waits for the photo, then saves it', async () => {
		open();
		await choose(input(), file('a.jpg'));
		await started();
		FakeUpload.sent[0].progress(40);
		await tick();
		expect(screen.getByText('Envoi en cours… 40 %')).toBeVisible();
		expect(button('Envoi de la photo…')).toBeDisabled();

		FakeUpload.sent[0].arrive('m1');
		await waitFor(() => expect(button(name)).toBeEnabled());
		expect(value(field)).toBe('m1');
		expect(screen.queryByText(/Envoi en cours/)).toBeNull();
	});

	it('gives the reason of a failure, sends the same file again, or saves without it', async () => {
		open();
		await choose(input(), file('a.jpg'));
		await started();
		FakeUpload.sent[0].drop();
		await waitFor(() => expect(screen.getByText('Erreur réseau pendant l’envoi')).toBeVisible());
		expect(button(name)).toBeEnabled();

		await fireEvent.click(button('Réessayer a.jpg'));
		await started(2);
		expect(FakeUpload.sent[1].body.get('uploadId')).toBe(FakeUpload.sent[0].body.get('uploadId'));
		FakeUpload.sent[1].drop();
		await waitFor(() => expect(button('Retirer a.jpg')).toBeVisible());

		await fireEvent.click(button('Retirer a.jpg'));
		expect(screen.queryByText('Erreur réseau pendant l’envoi')).toBeNull();
		expect(value(field)).toBe('');
		expect(button(name)).toBeEnabled();
	});

	it('asks before being left during a sending', async () => {
		open();
		await choose(input(), file('a.jpg'));
		await started();
		expect(leaveFor('/admin/talents')).toBe(false);
		await waitFor(() => expect(screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })).toBeVisible());
	});
});

describe('a photo of a Talent taken away', () => {
	it('does not come back when it arrives late', async () => {
		const fetched = vi.fn(async () => Response.json({}));
		vi.stubGlobal('fetch', fetched);
		openTalent();
		await choose(input(), file('a.jpg'));
		await started();
		// Wholly sent: only the answer is awaited.
		FakeUpload.sent[0].upload.onload?.();
		await fireEvent.click(button('Retirer a.jpg'));
		FakeUpload.sent[0].arrive('m1');
		await waitFor(() => expect(fetched).toHaveBeenCalledWith('/api/media/m1', { method: 'DELETE' }));
		expect(value('newMediaId')).toBe('');
		expect(screen.queryByRole('img', { name: 'Média envoyé' })).toBeNull();
	});

	it('is stopped while it is still leaving', async () => {
		openTalent();
		await choose(input(), file('a.jpg'));
		await started();
		await fireEvent.click(button('Retirer a.jpg'));
		expect(FakeUpload.sent[0].aborted).toBe(true);
		expect(button('Mettre à jour le talent')).toBeEnabled();
	});

	it('is not saved, once it has replaced the former one', async () => {
		openTalent({ id: 'old', url: '/old', type: 'image' });
		await choose(input(), file('a.jpg'));
		await started();
		FakeUpload.sent[0].arrive('m1');
		await waitFor(() => expect(value('newMediaId')).toBe('m1'));
		expect(screen.getAllByRole('img', { name: 'Média envoyé' })).toHaveLength(1);
		await fireEvent.click(button('Supprimer la photo'));
		expect(value('newMediaId')).toBe('');
		expect(value('mediaAction')).toBe('removed');
	});
});

describe('the field of photos and videos', () => {
	it('writes the limits it was given before the choice, under a photo already there too', () => {
		openField({ accept: 'image/*,video/*' });
		expect(screen.getByText('JPEG, PNG, WebP ou GIF · 10 Mo maximum')).toBeVisible();
		expect(screen.getByText('MP4, WebM ou MOV · 50 Mo maximum')).toBeVisible();
	});

	it('keeps the limit under the button that replaces a photo', () => {
		openField({ mode: 'single', accept: 'image/*', existingMedia: [{ id: 'a', url: '/a', type: 'image' }] });
		expect(screen.getByText('JPEG, PNG, WebP ou GIF · 10 Mo maximum')).toBeVisible();
	});

	it('refuses a file before sending it, with « Retirer » alone', async () => {
		openField({ accept: 'image/*' });
		await choose(input(), file('menu.jpg', { kind: 'pdf' }), file('lourde.jpg', { size: 12 * MO }));
		await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
		const [format, weight] = screen.getAllByRole('alert');
		expect(format).toHaveTextContent('Ce format n’est pas accepté. Choisissez une photo JPEG, PNG, WebP ou GIF.');
		expect(weight).toHaveTextContent('Cette photo est trop lourde : 12 Mo. Maximum : 10 Mo.');
		expect(FakeUpload.sent).toHaveLength(0);
		expect(screen.queryByRole('button', { name: /^Réessayer/ })).toBeNull();
		expect(screen.queryByText(/Envoi en cours/)).toBeNull();
		await fireEvent.click(button('Retirer menu.jpg'));
		expect(screen.getAllByRole('alert')).toHaveLength(1);
	});

	it('shows no broken picture for a file that is none', async () => {
		openField({ accept: 'image/*' });
		await choose(input(), file('menu.jpg'));
		const preview = await waitFor(() => document.querySelector('.progress-preview')!);
		await fireEvent.error(preview);
		expect(document.querySelector('.progress-preview')).toBeNull();
		expect(screen.getByText('menu.jpg')).toBeVisible();
	});

	it('takes what the server refuses as refused for good', async () => {
		openField();
		await choose(input(), file('a.jpg'));
		await started();
		FakeUpload.sent[0].answer(400, 'Cette photo est trop lourde : 12 Mo. Maximum : 10 Mo.');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('trop lourde'));
		expect(screen.queryByRole('button', { name: /^Réessayer/ })).toBeNull();
	});

	it('of two files at once, keeps the one that arrives and says why the other did not', async () => {
		const onUpload = vi.fn();
		openField({ onUpload });
		await choose(input(), file('a.jpg'), file('b.jpg'));
		await started();
		expect(screen.getByText('En attente…')).toBeVisible();
		FakeUpload.sent[0].drop();
		await started(2);
		FakeUpload.sent[1].arrive('m2');
		await waitFor(() => expect(onUpload).toHaveBeenCalledWith([expect.objectContaining({ id: 'm2' })]));
		expect(screen.getByRole('alert')).toHaveTextContent('Erreur réseau');
		expect(screen.getByText('a.jpg')).toBeVisible();
		expect(screen.queryByText('b.jpg')).toBeNull();
	});

	it.each([' ', 'Enter'])('opens the choice of a file with « %s »', async (key) => {
		openField();
		const opened = vi.spyOn(input() as HTMLInputElement, 'click');
		const zone = screen.getByRole('button', { name: /Choisir une|Cliquer ou glisser/ });
		// False: the page does not scroll under the space bar.
		expect(await fireEvent.keyDown(zone, { key })).toBe(false);
		expect(opened).toHaveBeenCalledOnce();
	});
});
