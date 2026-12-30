<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { Upload, X, Image as ImageIcon, AlertCircle, RefreshCw, GripVertical } from '@lucide/svelte';
	import type { Media } from '#lib/types/media.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { holdSending } from '#lib/utils/media-sending.svelte.ts';
	import MediaAltText from './MediaAltText.svelte';
	import {
		DEFAULT_LIMITS,
		HEAD_BYTES,
		limitsHint,
		refusalOf,
		typeOfContent,
		type MediaKind,
		type MediaLimits
	} from '#lib/utils/media-files.ts';

	const toast = getToastContext();

	interface Props {
		mode: 'single' | 'multiple';
		accept?: string;
		maxFiles?: number;
		existingMedia?: Media[];
		entityType: 'talent' | 'event' | 'site';
		entityId?: string;
		/** What an Event's uploads are for (issue 045): Visuals (the
		 * default) or Event Photos. */
		/** For the site, which of the home page's two it is. */
		role?: 'visual' | 'event_photo' | 'hero_image' | 'hero_video';
		/** The one shown as the cover among several. */
		coverId?: string | null;
		onUpload: (media: Media[]) => void;
		onRemove: (mediaId: string) => void;
		onReorder?: (mediaIds: string[]) => void;
		onBeforeRemove?: (mediaId: string, pressed: HTMLElement) => Promise<boolean>;
		/** Called once an image's alt texts are saved (issue 043). */
		onAltChange?: (mediaId: string, alt: { altEn: string | null; altFr: string | null }) => void;
	}

	let {
		mode,
		accept = 'image/*',
		maxFiles,
		existingMedia = [],
		entityType,
		entityId,
		role,
		coverId,
		onUpload,
		onRemove,
		onReorder,
		onBeforeRemove,
		onAltChange
	}: Props = $props();

	// Track current uploaded media (new uploads + existing)
	let uploadedMedia: Array<Media & { isNew?: boolean }> = $state(
		existingMedia.map((m) => ({ ...m, isNew: false }))
	);

	// The files chosen and not yet kept: on their way, waiting, failed or refused.
	interface UploadProgress {
		/** Names the sending: sent again, it gives no second photo. */
		id: string;
		file: File;
		progress: number;
		sending: boolean;
		error?: string;
		/** It will never go: nothing to try again. */
		refused?: boolean;
		preview?: string;
	}

	let uploadingFiles: UploadProgress[] = $state([]);
	let isDragOver = $state(false);
	let fileInput: HTMLInputElement;
	let opener: HTMLElement | undefined = $state();

	const kinds: MediaKind[] = $derived(
		accept === 'image/*' ? ['photo'] : accept === 'video/*' ? ['video'] : ['photo', 'video']
	);
	const limits = $derived((page.data.mediaLimits as MediaLimits | undefined) ?? DEFAULT_LIMITS);
	const hints = $derived(limitsHint(kinds, limits));

	/** How a photo or a video is called. */
	const nounOf = (media: Media) => (media.type === 'video' ? 'vidéo' : 'photo');
	const videoOnly = $derived(kinds.length === 1 && kinds[0] === 'video');
	const noun = $derived(videoOnly ? 'vidéo' : 'photo');

	const onItsWay = $derived(uploadingFiles.some((p) => !p.error));
	const sendingKind: MediaKind | null = $derived(
		!onItsWay ? null : uploadingFiles.every((p) => p.error || p.file.type.startsWith('video/')) ? 'video' : 'photo'
	);
	const beingSent = $derived(uploadingFiles.find((p) => p.sending));
	$effect(() => {
		const kind = sendingKind;
		if (kind) return untrack(() => holdSending(kind));
	});

	const find = (id: string) => uploadingFiles.find((p) => p.id === id);

	/** The first bytes of a file say what it is. */
	function headOf(file: File): Promise<Uint8Array> {
		return new Promise((resolve) => {
			const reader = new FileReader();
			reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
			reader.onerror = () => resolve(new Uint8Array());
			reader.readAsArrayBuffer(file.slice(0, HEAD_BYTES));
		});
	}

	async function refusalOfFile(id: string, file: File): Promise<string | null> {
		const type = typeOfContent(await headOf(file));
		const refusal = refusalOf({ size: file.size, type }, kinds, limits);
		if (refusal) return refusal;
		const before = uploadingFiles.slice(0, uploadingFiles.findIndex((p) => p.id === id));
		const kept = uploadedMedia.length + before.filter((p) => !p.error).length;
		return mode === 'multiple' && maxFiles !== undefined && kept >= maxFiles
			? `Maximum ${maxFiles} fichiers autorisés`
			: null;
	}

	/** An answer that says no to this file: the same one again would get the same. */
	class Refused extends Error {}

	// The requests under way. `left` once the whole file has gone to the server.
	const requests = new Map<string, { xhr: XMLHttpRequest; left: boolean }>();

	async function uploadFile(id: string, file: File, onProgress: (pct: number) => void): Promise<Media> {
		// Check for mock data mode
		const useMockData = import.meta.env.VITE_USE_MOCK_DATA === 'true';

		if (useMockData) {
			// Simulate upload with animated progress steps
			for (let pct = 0; pct <= 100; pct += 20) {
				await new Promise((resolve) => setTimeout(resolve, 150 + Math.random() * 200));
				onProgress(pct);
			}

			// Return mock media
			return {
				id: crypto.randomUUID(),
				url: `https://picsum.photos/seed/${Date.now()}/800/600`,
				s3Key: `mock/${entityType}/${crypto.randomUUID()}.webp`,
				mimeType: 'image/webp',
				size: file.size,
				type: 'image',
				eventId: null,
				talentId: null,
				isCover: false,
				role: entityType === 'event' ? ((role as 'visual' | 'event_photo') ?? 'visual') : null,
				siteRole: null,
				altEn: null,
				altFr: null,
				createdAt: new Date()
			};
		}

		// Real upload using XMLHttpRequest for progress tracking
		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			const request = { xhr, left: false };
			requests.set(id, request);
			const formData = new FormData();
			formData.append('file', file);
			formData.append('uploadId', id);
			formData.append('entityType', entityType);
			if (entityId) formData.append('entityId', entityId);
			if (role) formData.append('role', role);

			xhr.upload.onprogress = (e) => {
				if (e.lengthComputable) {
					onProgress(Math.round((e.loaded / e.total) * 100));
				}
			};
			xhr.upload.onload = () => (request.left = true);

			xhr.onload = () => {
				if (xhr.status === 200 || xhr.status === 201) {
					try {
						const response = JSON.parse(xhr.responseText);
						if (response.success && response.media && response.media.length > 0) {
							resolve(response.media[0]);
						} else {
							reject(new Error('Réponse du serveur invalide'));
						}
					} catch {
						reject(new Error('Impossible de lire la réponse du serveur'));
					}
				} else if (xhr.status === 401) {
					reject(new Error('Session expirée. Veuillez vous reconnecter.'));
				} else if (xhr.status === 413) {
					reject(new Refused('Ce fichier est trop lourd pour le serveur.'));
				} else {
					let message = 'Échec de l’envoi';
					try {
						const parsed = JSON.parse(xhr.responseText);
						if (parsed?.message) message = parsed.message;
					} catch {
						// An error page says nothing to the person.
					}
					reject(xhr.status === 400 ? new Refused(message) : new Error(message));
				}
			};

			xhr.onerror = () => reject(new Error('Erreur réseau pendant l’envoi'));
			xhr.onabort = () => reject(new Error('Envoi annulé'));

			xhr.open('POST', '/api/media/upload');
			xhr.send(formData);
		});
	}

	function createPreview(file: File): string | undefined {
		return file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
	}

	// One file at a time, in the order they were chosen.
	let queue = Promise.resolve();
	const enqueue = (id: string) => (queue = queue.then(() => send(id)));

	async function send(id: string) {
		const item = find(id);
		if (!item || item.error) return;
		item.sending = true;
		try {
			const media = await uploadFile(id, item.file, (pct) => {
				const current = find(id);
				if (current) current.progress = pct;
			});
			// Taken away while it travelled: it must not come back.
			if (!find(id)) return void discard(media.id);

			const newMedia = { ...media, isNew: true };
			uploadedMedia = mode === 'single' ? [newMedia] : [...uploadedMedia, newMedia];
			onUpload([newMedia]);
			forget(id);
		} catch (err) {
			const current = find(id);
			if (!current) return;
			current.sending = false;
			current.error = err instanceof Error ? err.message : 'Échec de l’envoi';
			current.refused = err instanceof Refused;
		} finally {
			requests.delete(id);
		}
	}

	/** A file that arrived after all, but was not wanted any more. */
	function discard(mediaId: string) {
		// Unanswered, it stays unlinked or in the Event's photos, where it can be removed.
		void fetch(`/api/media/${mediaId}`, { method: 'DELETE' }).catch(() => {});
	}

	function dropPreview(id: string) {
		const item = find(id);
		if (!item?.preview) return;
		URL.revokeObjectURL(item.preview);
		item.preview = undefined;
	}

	function forget(id: string) {
		dropPreview(id);
		uploadingFiles = uploadingFiles.filter((p) => p.id !== id);
	}

	/** « Retirer » : what has not wholly left is stopped, what has is deleted on arrival. */
	function takeAway(id: string) {
		const request = requests.get(id);
		forget(id);
		if (request && !request.left) request.xhr.abort();
	}

	onDestroy(() => {
		for (const { id } of [...uploadingFiles]) takeAway(id);
	});

	async function handleFiles(files: FileList | File[]) {
		let chosen = Array.from(files);
		if (mode === 'single') {
			chosen = chosen.slice(0, 1);
			if (chosen.length > 0) for (const { id } of [...uploadingFiles]) takeAway(id);
		}

		// All listed at once: the button that saves waits for the last of them.
		const added: UploadProgress[] = chosen.map((file) => ({
			id: crypto.randomUUID(),
			file,
			progress: 0,
			sending: false,
			preview: createPreview(file)
		}));
		uploadingFiles = [...uploadingFiles, ...added];

		for (const { id, file } of added) {
			const refusal = await refusalOfFile(id, file);
			const item = find(id);
			if (!item) continue;
			if (refusal) {
				item.error = refusal;
				item.refused = true;
			} else enqueue(id);
		}
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDragOver = false;

		if (e.dataTransfer?.files) {
			handleFiles(e.dataTransfer.files);
		}
	}

	function handleDragOver(e: DragEvent) {
		e.preventDefault();
		isDragOver = true;
	}

	function handleDragLeave(e: DragEvent) {
		e.preventDefault();
		isDragOver = false;
	}

	function handleClick() {
		fileInput?.click();
	}

	function handleKey(e: KeyboardEvent) {
		if (e.key !== 'Enter' && e.key !== ' ') return;
		// The space bar would scroll the page.
		e.preventDefault();
		handleClick();
	}

	function handleInputChange(e: Event) {
		const target = e.target as HTMLInputElement;
		if (target.files) {
			handleFiles(target.files);
			target.value = ''; // Reset input to allow selecting same file again
		}
	}

	async function handleRemove(mediaId: string, pressed: HTMLElement) {
		if (onBeforeRemove) {
			const confirmed = await onBeforeRemove(mediaId, pressed);
			if (!confirmed) return;
		}
		uploadedMedia = uploadedMedia.filter((m) => m.id !== mediaId);
		onRemove(mediaId);
	}

	async function handleRetry(id: string) {
		const item = find(id);
		if (!item) return;
		item.error = undefined;
		item.progress = 0;
		enqueue(id);
		await tick();
		opener?.focus();
	}

	async function handleDismiss(id: string) {
		takeAway(id);
		await tick();
		opener?.focus();
	}

	function handleDragStart(e: DragEvent, index: number) {
		if (!onReorder) return;
		e.dataTransfer!.setData('text/plain', index.toString());
	}

	function handleDragOverItem(e: DragEvent, index: number) {
		if (!onReorder) return;
		e.preventDefault();
	}

	function handleDropItem(e: DragEvent, targetIndex: number) {
		if (!onReorder) return;
		e.preventDefault();
		const fromIndex = parseInt(e.dataTransfer!.getData('text/plain'));

		if (fromIndex !== targetIndex) move(fromIndex, targetIndex);
	}

	function move(fromIndex: number, targetIndex: number) {
		const newMedia = [...uploadedMedia];
		const [moved] = newMedia.splice(fromIndex, 1);
		newMedia.splice(targetIndex, 0, moved);
		uploadedMedia = newMedia;
		onReorder?.(newMedia.map((m) => m.id));
	}

	// The new place of what was moved with « Avancer » or « Reculer », said to screen readers.
	let moved = $state('');

	async function step(index: number, by: -1 | 1, pressed: HTMLButtonElement) {
		const target = index + by;
		if (target < 0 || target >= uploadedMedia.length) return;
		const media = uploadedMedia[index];
		move(index, target);
		const name = media.type === 'video' ? 'Vidéo' : 'Photo';
		moved = `${name} ${target + 1} sur ${uploadedMedia.length}${media.id === coverId ? ', couverture' : ''}`;
		await tick();
		// The browser lets the keyboard go when what holds it changes place.
		pressed.focus();
	}

	function altSaved(mediaId: string, alt: { altEn: string | null; altFr: string | null }) {
		const item = uploadedMedia.find((m) => m.id === mediaId);
		if (item) Object.assign(item, alt);
		onAltChange?.(mediaId, alt);
	}

	// Sync with existingMedia prop changes
	$effect(() => {
		uploadedMedia = existingMedia.map((m) => ({ ...m, isNew: false }));
	});
</script>

{#snippet preview(media: Media)}
	{#if media.type === 'video'}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video src={media.url} class="media-preview" preload="metadata" muted playsinline></video>
	{:else}
		<img src={media.url} alt={media.altFr || media.altEn || 'Média envoyé'} class="media-preview" />
	{/if}
{/snippet}

{#snippet altFields(media: Media)}
	{#if media.type === 'image'}
		<MediaAltText {media} onSaved={(alt) => altSaved(media.id, alt)} />
	{/if}
{/snippet}

<div class="media-upload">
	<!-- Hidden file input — always in the DOM so fileInput binding is never undefined -->
	<input
		bind:this={fileInput}
		type="file"
		{accept}
		multiple={mode === 'multiple'}
		onchange={handleInputChange}
		class="hidden-input"
		aria-hidden="true"
	/>

	<!-- Upload Zone -->
	{#if mode === 'single' && uploadedMedia.length > 0}
		<!-- Single mode with existing upload - show replace button -->
		<div class="media-grid">
			{#each uploadedMedia as media (media.id)}
				<div class="media-cell">
				<div class="media-item">
					{@render preview(media)}
					<button
						type="button"
						class="remove-btn"
						onclick={(e) => handleRemove(media.id, e.currentTarget)}
						aria-label="Supprimer la {nounOf(media)}"
					>
						<X size={16} />
					</button>
					{#if entityType !== 'site'}
						<div class="media-badge">Couverture</div>
					{/if}
				</div>
				{@render altFields(media)}
				</div>
			{/each}
		</div>
		<button
			bind:this={opener}
			type="button"
			class="replace-btn"
			onclick={() => !onItsWay && handleClick()}
			class:loading={onItsWay}
			aria-disabled={onItsWay}
		>
			{#if onItsWay}
				<RefreshCw size={16} class="animate-spin" />
				<span class="tabular-nums">Envoi en cours… {beingSent?.progress ?? 0}&nbsp;%</span>
			{:else}
				<Upload size={16} />
				Remplacer la {noun}
			{/if}
		</button>
		<p class="mt-1 text-xs text-foreground-alt">
			{#each hints as hint (hint)}<span class="block">{hint}</span>{/each}
		</p>
	{:else if mode === 'single' || maxFiles === undefined || uploadedMedia.length < maxFiles}
		<div
			bind:this={opener}
			class="upload-zone"
			aria-label={mode === "single" ? `Choisir une ${noun}` : undefined}
			class:drag-over={isDragOver}
			ondrop={handleDrop}
			ondragover={handleDragOver}
			ondragleave={handleDragLeave}
			onclick={handleClick}
			role="button"
			tabindex="0"
			onkeydown={handleKey}
		>
			<Upload size={32} class="upload-icon" />
			<p class="upload-text">
				{mode === 'single' ? `Cliquer ou glisser une ${noun}` : `Cliquer ou glisser des ${videoOnly ? 'vidéos' : 'fichiers'}${maxFiles !== undefined ? ` (max ${maxFiles})` : ''}`}
			</p>
			<p class="upload-hint">
				{#each hints as hint (hint)}<span class="block">{hint}</span>{/each}
			</p>
		</div>
	{/if}

	<!-- Upload Progress -->
	{#if uploadingFiles.length > 0}
		<div class="upload-progress-list">
			{#each uploadingFiles as progress (progress.id)}
				<div class="upload-progress-item" class:error={!!progress.error}>
					{#if progress.preview}
						<!-- A file that is no image after all, or one the browser cannot draw (HEIC). -->
						<img src={progress.preview} alt="" class="progress-preview" onerror={() => dropPreview(progress.id)} />
					{:else}
						<div class="progress-placeholder">
							<ImageIcon size={24} />
						</div>
					{/if}
					<div class="progress-info">
						<p class="progress-name">{progress.file.name}</p>
						{#if progress.error}
							<p class="progress-error" role="alert">
								<AlertCircle size={14} class="shrink-0" />
								{progress.error}
							</p>
						{:else if progress.sending}
							<div class="progress-bar-container">
								<div class="progress-bar" style="width: {progress.progress}%"></div>
							</div>
							<p class="progress-percent">Envoi en cours… {progress.progress}&nbsp;%</p>
						{:else}
							<p class="progress-percent">En attente…</p>
						{/if}
						<div class="progress-actions">
							{#if progress.error && !progress.refused}
								<button type="button" class="retry-btn" aria-label="Réessayer {progress.file.name}" onclick={() => handleRetry(progress.id)}>
									<RefreshCw size={14} />
									Réessayer
								</button>
							{/if}
							<button type="button" class="retry-btn" aria-label="Retirer {progress.file.name}" onclick={() => handleDismiss(progress.id)}>
								<X size={14} />
								Retirer
							</button>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Uploaded Media Grid (for multiple mode) -->
	{#if mode === 'multiple' && uploadedMedia.length > 0}
		{#if onReorder}
			<p class="mt-4 text-xs text-foreground-alt">Changez l’ordre avec « Avancer » et « Reculer », ou en glissant à la souris.</p>
		{/if}
		<div class="media-grid">
			{#each uploadedMedia as media, index (media.id)}
				<div class="media-cell">
				<div
					class="media-item"
					draggable={!!onReorder}
					ondragstart={(e) => handleDragStart(e, index)}
					ondragover={(e) => handleDragOverItem(e, index)}
					ondrop={(e) => handleDropItem(e, index)}
				>
					{@render preview(media)}
					<button
						type="button"
						class="remove-btn"
						onclick={(e) => handleRemove(media.id, e.currentTarget)}
						aria-label="Supprimer la {nounOf(media)} {index + 1}"
					>
						<X size={16} />
					</button>
					{#if media.id === coverId}
						<div class="media-badge cover-badge">Couverture</div>
					{:else}
						<div class="media-badge">{index + 1}</div>
					{/if}
					{#if onReorder}
						<div class="drag-handle">
							<GripVertical size={16} />
						</div>
					{/if}
				</div>
				{#if onReorder}
					<div class="order-actions">
						{#each [{ by: -1, verb: 'Avancer', off: index === 0 }, { by: 1, verb: 'Reculer', off: index === uploadedMedia.length - 1 }] as const as { by, verb, off } (by)}
							<!-- Switched off, it keeps the keyboard. -->
							<button
								type="button"
								class="order-btn"
								aria-disabled={off}
								aria-label="{verb} la {nounOf(media)} {index + 1} sur {uploadedMedia.length}"
								onclick={(e) => step(index, by, e.currentTarget)}
							>
								{verb}
							</button>
						{/each}
					</div>
				{/if}
				{@render altFields(media)}
				</div>
			{/each}
		</div>
	{/if}
	<p class="sr-only" aria-live="polite">{moved}</p>
</div>

<style>
	.media-upload {
		width: 100%;
	}

	/* Upload Zone */
	.upload-zone {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 2rem;
		border: 2px dashed var(--border-input);
		border-radius: 0.5rem;
		background-color: var(--muted);
		cursor: pointer;
		transition: all 0.2s;
		min-height: 150px;
	}

	.upload-zone:hover {
		border-color: var(--border-input-hover);
		background-color: var(--surface);
	}

	.upload-zone.drag-over {
		border-color: #3b82f6;
		background-color: color-mix(in srgb, #3b82f6 12%, var(--background));
	}

	.upload-zone:focus-visible {
		outline: 2px solid #3b82f6;
		outline-offset: 2px;
	}

	.upload-icon {
		color: var(--muted-foreground);
		margin-bottom: 0.5rem;
	}

	.upload-text {
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--foreground-alt);
		margin: 0;
	}

	.upload-hint {
		font-size: 0.75rem;
		color: var(--muted-foreground);
		margin: 0.25rem 0 0 0;
		text-align: center;
	}

	.hidden-input {
		display: none;
	}

	/* Upload Progress */
	.upload-progress-list {
		margin-top: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.upload-progress-item {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem;
		background-color: var(--muted);
		border: 1px solid var(--border-card);
		border-radius: 0.5rem;
	}

	.upload-progress-item.error {
		background-color: color-mix(in srgb, #dc2626 8%, var(--background));
		border-color: color-mix(in srgb, #dc2626 35%, var(--background));
	}

	.progress-preview {
		width: 48px;
		height: 48px;
		object-fit: cover;
		border-radius: 0.25rem;
		flex-shrink: 0;
	}

	.progress-placeholder {
		width: 48px;
		height: 48px;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--surface);
		border-radius: 0.25rem;
		color: var(--muted-foreground);
		flex-shrink: 0;
	}

	.progress-info {
		flex: 1;
		min-width: 0;
	}

	.progress-name {
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--foreground-alt);
		margin: 0 0 0.25rem 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.progress-error {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.75rem;
		color: #b91c1c;
		margin: 0 0 0.25rem 0;
	}

	:global(.dark) .progress-error {
		color: #fca5a5;
	}

	.progress-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.25rem;
	}

	.retry-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem 0.5rem;
		font-size: 0.75rem;
		color: var(--foreground-alt);
		background-color: var(--background);
		border: 1px solid var(--border-input);
		border-radius: 0.25rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.retry-btn:hover {
		background-color: var(--muted);
	}

	@media (max-width: 1023px) {
		.retry-btn,
		.replace-btn {
			min-height: 44px;
		}
	}

	.progress-bar-container {
		height: 4px;
		background-color: var(--surface);
		border-radius: 2px;
		overflow: hidden;
	}

	.progress-bar {
		height: 100%;
		background-color: #3b82f6;
		transition: width 0.3s;
	}

	.progress-percent {
		font-size: 0.75rem;
		color: var(--muted-foreground);
		margin: 0.25rem 0 0 0;
	}

	/* Media Grid */
	.media-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 0.75rem;
		margin-top: 1rem;
	}

	.media-item {
		position: relative;
		aspect-ratio: 1;
		border-radius: 0.5rem;
		overflow: hidden;
		background-color: var(--muted);
		cursor: grab;
	}

	.media-cell {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
	}

	.order-actions {
		display: flex;
		gap: 0.5rem;
	}

	.order-btn {
		flex: 1;
		padding: 0.25rem 0.5rem;
		font-size: 0.75rem;
		color: var(--foreground-alt);
		background-color: var(--background);
		border: 1px solid var(--border-input);
		border-radius: 0.25rem;
		cursor: pointer;
	}

	.order-btn[aria-disabled='true'] {
		opacity: 0.4;
		cursor: default;
	}

	@media (max-width: 1023px) {
		.order-btn {
			min-height: 44px;
		}
	}

	.media-item:active {
		cursor: grabbing;
	}

	.media-preview {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.remove-btn {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		width: 24px;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: rgba(0, 0, 0, 0.6);
		color: white;
		border: none;
		border-radius: 50%;
		cursor: pointer;
		transition: background-color 0.2s;
	}

	.remove-btn:hover {
		background-color: rgba(220, 38, 38, 0.9);
	}

	.media-badge {
		position: absolute;
		bottom: 0.5rem;
		left: 0.5rem;
		padding: 0.125rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: white;
		background-color: rgba(0, 0, 0, 0.6);
		border-radius: 0.25rem;
	}

	.media-badge.cover-badge {
		background-color: #1d4ed8;
	}

	.drag-handle {
		position: absolute;
		top: 0.5rem;
		left: 0.5rem;
		width: 24px;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: color-mix(in srgb, var(--background) 85%, transparent);
		border-radius: 0.25rem;
		color: var(--foreground-alt);
	}

	/* Replace Button */
	.replace-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.75rem;
		padding: 0.5rem 1rem;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--foreground-alt);
		background-color: var(--background);
		border: 1px solid var(--border-input);
		border-radius: 0.375rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.replace-btn:hover {
		background-color: var(--muted);
		border-color: var(--border-input-hover);
	}

	.replace-btn.loading {
		opacity: 0.7;
		cursor: not-allowed;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.animate-spin {
		animation: spin 1s linear infinite;
	}
</style>
