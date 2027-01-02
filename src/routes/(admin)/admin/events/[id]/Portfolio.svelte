<script lang="ts">
	// « Portfolio » tab (issue 045, ADR 0007): what the Event's project page
	// shows once it is in the Portfolio — the Recap, in French and English,
	// and the Event Photos taken at the Event, one of them the project
	// cover. Event Photos are kept apart from the announcement Visuals
	// (« Visuels »): each tab shows only its own. Joining the Portfolio
	// itself is set in « Essentiel », once the Event is over.
	import { enhance, deserialize } from '$app/forms';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import DeletePhoto from './DeletePhoto.svelte';
	import { mediaSending } from '#lib/utils/media-sending.svelte.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { Media } from '#lib/types/media.ts';
	import type { EventWarning } from '#lib/utils/event-warnings.ts';
	import { projectPhotosOf, projectVideosOf } from '#lib/utils/event-photos.ts';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { canJoinPortfolio } from '#lib/utils/event-access.ts';
	import { longDate, PARIS } from '#lib/utils/french-dates.ts';
	import { tabSaving, type EditorEvent } from './editor-forms';
	import { keepEdits } from '#lib/utils/editor-refresh.ts';
	import { reportChange } from '#lib/utils/editor-save-form.ts';
	import EnglishVersion from '#lib/components/admin/EnglishVersion.svelte';
	import type { PortfolioValues } from '#lib/utils/event-warnings-live.ts';

	let {
		event,
		lastSeatingStart = null,
		warnings = [],
		onAltChange,
		part,
	}: {
		event: EditorEvent;
		/** When the Event's last Seating starts: until then the tab is locked. */
		lastSeatingStart?: Date | string | null;
		/** The Portfolio list (issue 045): warnings only, never blocking. */
		warnings?: EventWarning[];
		onAltChange?: (mediaId: string, alt: { altEn: string | null; altFr: string | null }) => void;
		/** One of the two alone, on the page of a past Event; left out, the whole tab. */
		part?: 'recap' | 'photos';
	} = $props();

	const CARD = 'bg-background rounded-lg border border-border-card p-4 lg:p-8';

	const toast = getToastContext();

	// ---- Recap -------------------------------------------------------------
	let recapFr = $state(event?.recapFr ?? '');
	let recapEn = $state(event?.recapEn ?? '');
	// The project tint (issue 085): '' when removed, saved with the Recap.
	let tintColor = $state(event?.tintColor ?? '');

	// The English may have been generated from the French on save: it is
	// taken back, unless edited since the save started (issue 018).
	let sent: { recapEn: string };
	const saveRecap = tabSaving(toast, 'Récap enregistré', {
		before: () => {
			sent = { recapEn };
		},
		refresh: () => {
			({ recapEn } = keepEdits(sent, { recapEn }, { recapEn: event?.recapEn ?? '' }));
		},
	});

	// ---- Event Photos and project videos --------------------------------
	// What the uploaders start from: replaced as a whole to put it back as
	// saved (« Annuler », issue 020). The videos (issue 084) are Event media
	// of the same role, kept in their own list: never a cover choice.
	let existingPhotos = $state.raw(projectPhotosOf(event?.media));
	let existingVideos = $state.raw(projectVideosOf(event?.media));
	let photos: Media[] = $state([...existingPhotos]);
	let videos: Media[] = $state([...existingVideos]);
	let coverId: string | null = $state(existingPhotos.find((photo) => photo.isCover)?.id ?? null);
	let photosFormEl: HTMLFormElement | undefined = $state();

	function handleUpload(uploaded: Media[]) {
		photos = [...photos, ...uploaded];
		// The first photo becomes the cover until another is chosen.
		if (!coverId && photos.length > 0) coverId = photos[0].id;
		reportChange(photosFormEl);
	}

	function handleRemove(mediaId: string) {
		photos = photos.filter((photo) => photo.id !== mediaId);
		videos = videos.filter((video) => video.id !== mediaId);
		if (coverId === mediaId) coverId = photos[0]?.id ?? null;
		reportChange(photosFormEl);
	}

	function handleReorder(mediaIds: string[]) {
		photos = mediaIds
			.map((id) => photos.find((photo) => photo.id === id))
			.filter((photo): photo is Media => photo !== undefined);
		reportChange(photosFormEl);
	}

	function handleVideoUpload(uploaded: Media[]) {
		videos = [...videos, ...uploaded];
		reportChange(photosFormEl);
	}

	function handleVideoReorder(mediaIds: string[]) {
		videos = mediaIds
			.map((id) => videos.find((video) => video.id === id))
			.filter((video): video is Media => video !== undefined);
		reportChange(photosFormEl);
	}

	const savePhotos = tabSaving(toast, 'Photos de l’événement enregistrées');

	// Removing a saved photo deletes it at once, after confirmation.
	let deletion: DeletePhoto | undefined = $state();
	const beforeRemove = (mediaId: string) => deletion?.ask(mediaId) ?? Promise.resolve(false);

	const inPortfolio = $derived(event?.isPortfolio === true);
	// The Recap and Event Photos are written after the Event (ADR 0007): the
	// tab stays visible so the feature is known, but opens once it is over.
	const over = $derived(
		canJoinPortfolio(
			{ visibility: event?.visibility ?? 'draft', lastSeatingStart: lastSeatingStart ? new Date(lastSeatingStart) : null },
			new Date()
		)
	);

	/** Back to the saved Recap (a published Event's « Annuler », issue 020). */
	export function restoreRecap() {
		recapFr = event?.recapFr ?? '';
		recapEn = event?.recapEn ?? '';
		tintColor = event?.tintColor ?? '';
	}

	/** Back to the saved Event Photos (« Annuler », issue 020). Uploads and
	 * deletions are stored at once: the page data is reloaded first. */
	export function restorePhotos() {
		existingPhotos = projectPhotosOf(event?.media);
		existingVideos = projectVideosOf(event?.media);
		photos = [...existingPhotos];
		videos = [...existingVideos];
		coverId = existingPhotos.find((photo) => photo.isCover)?.id ?? null;
	}

	/** What this tab holds now, saved or not: the Portfolio list and the
	 * tab mark follow it as it is typed (issue 021). */
	export function warningValues(): PortfolioValues {
		return { recapEn, recapFr, photos, videos, coverId };
	}
</script>

{#snippet recapForm()}
	<!-- Recap -->
	<div class={part ? '' : CARD}>
		<form method="POST" action="?/updateEvent" data-editor-form="recap" use:enhance={saveRecap.enhance} class="space-y-6">
			<div class={part ? 'hidden' : ''}>
				<h3 class="text-base font-semibold text-foreground mb-1">Récap</h3>
				<p class="text-xs text-muted-foreground">
					Ce qui s’est passé, écrit après l’événement. La page du projet s’ouvre sur ce texte ; une ligne
					vide sépare les paragraphes, le premier est mis en avant.
				</p>
			</div>

			<div>
				<label for="recapFr" class="block text-sm font-medium text-foreground-alt mb-2">Récap</label>
				<textarea
					id="recapFr"
					name="recapFr"
					bind:value={recapFr}
					rows="7"
					class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-y"
				></textarea>
				{#if part}
					<p class="mt-2 text-xs text-muted-foreground">Ce qui s’est passé. Le premier paragraphe est mis en avant sur le site ; une ligne vide les sépare.</p>
				{/if}
			</div>

			<EnglishVersion folded={!!part}>
				<div>
					<label for="recapEn" class="block text-sm font-medium text-foreground-alt mb-2">Récap (anglais)</label>
					<textarea
						id="recapEn"
						name="recapEn"
						bind:value={recapEn}
						rows="7"
						class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-y"
					></textarea>
					<p class="text-xs text-muted-foreground mt-2">Si une langue est vide, l’autre est affichée.</p>
				</div>
			</EnglishVersion>

			<div>
				<span class="block text-sm font-medium text-foreground-alt mb-2">Teinte du projet</span>
				<div class="flex flex-wrap items-center gap-3">
					<input
						type="color"
						aria-label="Teinte du projet"
						value={tintColor || '#171717'}
						oninput={(event) => (tintColor = event.currentTarget.value)}
						class="h-10 w-14 cursor-pointer border border-border-input bg-background p-1"
					/>
					<span class="font-mono text-sm text-foreground">{tintColor || 'Aucune'}</span>
					<button
						type="button"
						onclick={(click) => {
							tintColor = '';
							reportChange(click.currentTarget.form);
						}}
						disabled={!tintColor}
						class="text-sm underline underline-offset-2 disabled:opacity-40 disabled:no-underline"
					>
						Retirer la teinte
					</button>
				</div>
				<input type="hidden" name="tintColor" value={tintColor} />
				<p class="text-xs text-muted-foreground mt-2">
					Une couleur profonde tirée des photos. Elle sert de fond à la bande du projet sur la page d’accueil.
				</p>
			</div>

			<!-- Hidden on a Draft, which saves itself (issue 018). -->
			<div data-editor-save class="flex pt-4 border-t border-border-card">
				<SendButton busy={saveRecap.busy} doing="Enregistrement…"
					class="sm:ml-auto px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
				>
					Enregistrer le récap
				</SendButton>
			</div>
		</form>
	</div>
{/snippet}

{#snippet photosForm()}
	<!-- Event Photos -->
	<div class={part ? '' : CARD}>
		<form bind:this={photosFormEl} method="POST" action="?/updateEventPhotos" data-editor-form="event-photos" use:enhance={savePhotos.enhance} class="space-y-6">
			<div>
				<h3 class="text-base font-semibold text-foreground mb-1">Photos de l’événement</h3>
				<p class="text-xs text-muted-foreground">
					{part ? 'Les photos prises pendant l’événement.' : 'Les photos prises pendant l’événement, distinctes des visuels d’annonce.'} Le texte alternatif de
					chaque image, en français et en anglais, est enregistré dès qu’un champ est quitté.
				</p>
			</div>

			<MediaUpload
				mode="multiple"
				entityType="event"
				entityId={event?.id}
				role="event_photo"
				existingMedia={existingPhotos}
				{coverId}
				onUpload={handleUpload}
				onRemove={handleRemove}
				onReorder={handleReorder}
				onBeforeRemove={event ? beforeRemove : undefined}
				{onAltChange}
			/>

			<div class="mt-6">
				<h4 class="text-sm font-medium text-foreground-alt mb-1">Vidéos du projet</h4>
				<p class="text-xs text-muted-foreground mb-3">
					Les vidéos de promotion du projet, affichées sur sa page après la couverture. Elles ne peuvent pas
					être la couverture.
				</p>
				<MediaUpload
					mode="multiple"
					accept="video/*"
					entityType="event"
					entityId={event?.id}
					role="event_photo"
					existingMedia={existingVideos}
					onUpload={handleVideoUpload}
					onRemove={handleRemove}
					onReorder={handleVideoReorder}
					onBeforeRemove={event ? beforeRemove : undefined}
					{onAltChange}
				/>
			</div>

			{#if photos.length > 0}
				<fieldset>
					<legend class="text-sm font-medium text-foreground-alt mb-1">Couverture du projet</legend>
					<p class="text-xs text-muted-foreground mb-3">
						Ouvre la page du projet et le représente dans « Projets » et la galerie de la page d’accueil.
					</p>
					<div class="flex flex-wrap gap-3">
						{#each photos as photo (photo.id)}
							<label class="relative cursor-pointer">
								<input type="radio" name="eventPhotoCoverChoice" value={photo.id} bind:group={coverId} class="peer sr-only" />
								<img
									src={photo.url}
									alt={mediaAlt(photo, 'fr', 'Photo de l’événement')}
									class="size-20 object-cover rounded-md border-2 border-transparent opacity-70 peer-checked:opacity-100 peer-checked:border-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-foreground peer-focus-visible:ring-offset-2"
								/>
								{#if coverId === photo.id}
									<span class="absolute bottom-1 left-1 rounded bg-foreground px-1.5 py-0.5 text-xs font-medium text-background">Couverture</span>
								{/if}
							</label>
						{/each}
					</div>
				</fieldset>
			{/if}

			<input type="hidden" name="eventPhotoIds" value={JSON.stringify([...photos, ...videos].map((photo) => photo.id))} />
			<input type="hidden" name="eventPhotoCoverId" value={coverId ?? ''} />

			<!-- Hidden on a Draft, which saves itself (issue 018). -->
			<div data-editor-save class="flex pt-4 border-t border-border-card">
				<SendButton busy={savePhotos.busy || mediaSending.busy} doing={mediaSending.busy ? mediaSending.doing : 'Enregistrement…'}
					class="sm:ml-auto px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
				>
					Enregistrer les photos
				</SendButton>
			</div>
		</form>
	</div>
{/snippet}

{#if part === 'recap'}
	{@render recapForm()}
{:else if part === 'photos'}
	{@render photosForm()}
{:else if !over}
	<div class="bg-background rounded-lg border border-border-card p-4 lg:p-8">
		<h2 class="text-lg font-semibold text-foreground mb-1">Portfolio</h2>
		<p class="text-sm text-foreground-alt">Disponible une fois l’événement terminé.</p>
		<p class="text-sm text-muted-foreground mt-2">
			{#if lastSeatingStart}
				Le récap et les photos de l’événement s’ajoutent après sa dernière séance, prévue le
				{longDate(lastSeatingStart, event?.timeZone ?? PARIS)}.
			{:else}
				Le récap et les photos de l’événement s’ajoutent après sa dernière séance ; renseignez d’abord ses
				dates dans « Dates & séances ». Pour un événement passé, saisissez ses vraies dates : l’onglet s’ouvre aussitôt.
			{/if}
		</p>
	</div>
{:else}

<div class="space-y-6">
	<div class="bg-background rounded-lg border border-border-card p-4 lg:p-8">
		<h2 class="text-lg font-semibold text-foreground mb-1">Portfolio</h2>
		<p class="text-sm text-muted-foreground">
			{#if inPortfolio}
				Cet événement est dans le Portfolio : sa page publique présente le projet — récap, photos de
				l’événement, générique, dates et lieu — à la place du texte d’annonce, des séances et des tarifs.
			{:else}
				Une fois l’événement dans le Portfolio (à cocher dans le menu Publication, à côté du titre, une fois
				sa dernière séance commencée), sa page publique présente ce récap et ces photos à la place de l’annonce.
			{/if}
		</p>

		{#if warnings.length > 0}
			<!-- The Portfolio list (issue 045): warnings only, adding to the
			     Portfolio is never refused for them. -->
			<div class="mt-5 border-t border-border-card pt-4" aria-label="À vérifier pour le Portfolio">
				<p class="text-sm font-medium text-foreground mb-2">À vérifier pour le Portfolio</p>
				<ul class="space-y-1.5 text-sm text-foreground-alt list-disc pl-5">
					{#each warnings as warning (warning.code)}
						<li>{warning.message}</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>

	{@render recapForm()}
	{@render photosForm()}
</div>
{/if}

{#if part !== 'recap'}<DeletePhoto bind:this={deletion} form={photosFormEl} />{/if}
