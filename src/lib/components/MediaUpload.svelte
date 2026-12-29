<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { Upload, X, Image as ImageIcon, AlertCircle, RefreshCw, GripVertical } from '@lucide/svelte';
	import type { Media } from '#lib/types/media.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { holdSending } from '#lib/utils/media-sending.svelte.ts';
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
		entityType: 'talent' | 'event';
		entityId?: string;
		/** What an Event's uploads are for (issue 045): Visuals (the
		 * default) or Event Photos. */
		role?: 'visual' | 'event_photo';
		onUpload: (media: Media[]) => void;
		onRemove: (mediaId: string) => void;
		onReorder?: (mediaIds: string[]) => void;
		onBeforeRemove?: (mediaId: string) => Promise<boolean>;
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

	const onItsWay = $derived(uploadingFiles.some((p) => !p.error));
	const beingSent = $derived(uploadingFiles.find((p) => p.sending));
	$effect(() => {
		if (onItsWay) return untrack(holdSending);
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
				role: entityType === 'event' ? (role ?? 'visual') : null,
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

	async function handleRemove(mediaId: string) {
		if (onBeforeRemove) {
			const confirmed = await onBeforeRemove(mediaId);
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

		if (fromIndex !== targetIndex) {
			const newMedia = [...uploadedMedia];
			const [moved] = newMedia.splice(fromIndex, 1);
			newMedia.splice(targetIndex, 0, moved);
			uploadedMedia = newMedia;
			onReorder(newMedia.map((m) => m.id));
		}
	}

	// Alt text per image (issue 043): typed under each image and saved on
	// its own as soon as a field is left, so it is editable after upload.
	type AltKey = 'altEn' | 'altFr';
	let altSaving: Record<string, boolean> = $state({});
	let altSaved: Record<string, boolean> = $state({});

	async function saveAlt(mediaId: string, key: AltKey, value: string) {
		const item = uploadedMedia.find((m) => m.id === mediaId);
		if (!item) return;
		const text = value.trim() === '' ? null : value.trim();
		if ((item[key] ?? null) === text) return;

		const previous = item[key] ?? null;
		item[key] = text;
		altSaved[mediaId] = false;

		if (import.meta.env.VITE_USE_MOCK_DATA === 'true') {
			onAltChange?.(mediaId, { altEn: item.altEn ?? null, altFr: item.altFr ?? null });
			altSaved[mediaId] = true;
			return;
		}

		altSaving[mediaId] = true;
		try {
			const res = await fetch(`/api/media/${mediaId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ [key]: text })
			});
			if (!res.ok) {
				let message = 'Échec de l’enregistrement du texte alternatif';
				try {
					const parsed = await res.json();
					if (parsed?.message) message = parsed.message;
				} catch {
					// keep the default message
				}
				throw new Error(message);
			}
			// The English may have been generated from the French.
			const saved = (await res.json()) as { altEn?: string | null };
			if (key === 'altFr') item.altEn = saved.altEn ?? null;
			onAltChange?.(mediaId, { altEn: item.altEn ?? null, altFr: item.altFr ?? null });
			altSaved[mediaId] = true;
		} catch (err) {
			item[key] = previous;
			toast?.error('Erreur', err instanceof Error ? err.message : 'Échec de l’enregistrement');
		} finally {
			altSaving[mediaId] = false;
		}
	}

	// Sync with existingMedia prop changes
	$effect(() => {
		uploadedMedia = existingMedia.map((m) => ({ ...m, isNew: false }));
	});
</script>

{#snippet altFields(media: Media)}
	{#if media.type === 'image'}
		<div class="media-alt">
			<label class="alt-label">
				<span>Texte alternatif (FR)</span>
				<input
					type="text"
					class="alt-input"
					maxlength="500"
					value={media.altFr ?? ''}
					placeholder="Décrire l’image"
					onchange={(e) => saveAlt(media.id, 'altFr', e.currentTarget.value)}
				/>
			</label>
			<label class="alt-label">
				<span>Texte alternatif (EN)</span>
				<input
					type="text"
					class="alt-input"
					maxlength="500"
					value={media.altEn ?? ''}
					placeholder="Describe the image"
					onchange={(e) => saveAlt(media.id, 'altEn', e.currentTarget.value)}
				/>
			</label>
			<p class="alt-status" aria-live="polite">
				{#if altSaving[media.id]}
					Enregistrement…
				{:else if altSaved[media.id]}
					Texte alternatif enregistré
				{:else if !media.altFr?.trim() || !media.altEn?.trim()}
					Texte alternatif manquant
				{/if}
			</p>
		</div>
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
					<img src={media.url} alt={media.altFr || media.altEn || 'Média envoyé'} class="media-preview" />
					<button
						type="button"
						class="remove-btn"
						onclick={() => handleRemove(media.id)}
						aria-label="Supprimer le média"
					>
						<X size={16} />
					</button>
					<div class="media-badge">Couverture</div>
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
				Remplacer la photo
			{/if}
		</button>
		<p class="mt-1 text-xs text-foreground-alt">
			{#each hints as hint (hint)}<span class="block">{hint}</span>{/each}
		</p>
	{:else if mode === 'single' || maxFiles === undefined || uploadedMedia.length < maxFiles}
		<div
			bind:this={opener}
			class="upload-zone"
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
				{mode === 'single' ? 'Cliquer ou glisser une photo' : maxFiles !== undefined ? `Cliquer ou glisser des fichiers (max ${maxFiles})` : 'Cliquer ou glisser des fichiers'}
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
					<img src={media.url} alt={media.altFr || media.altEn || 'Média envoyé'} class="media-preview" />
					<button
						type="button"
						class="remove-btn"
						onclick={() => handleRemove(media.id)}
						aria-label="Supprimer le média"
					>
						<X size={16} />
					</button>
					{#if index === 0}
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
				{@render altFields(media)}
				</div>
			{/each}
		</div>
	{/if}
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
		border: 2px dashed #e5e7eb;
		border-radius: 0.5rem;
		background-color: #f9fafb;
		cursor: pointer;
		transition: all 0.2s;
		min-height: 150px;
	}

	.upload-zone:hover {
		border-color: #d1d5db;
		background-color: #f3f4f6;
	}

	.upload-zone.drag-over {
		border-color: #3b82f6;
		background-color: #eff6ff;
	}

	.upload-zone:focus-visible {
		outline: 2px solid #3b82f6;
		outline-offset: 2px;
	}

	.upload-icon {
		color: #9ca3af;
		margin-bottom: 0.5rem;
	}

	.upload-text {
		font-size: 0.875rem;
		font-weight: 500;
		color: #374151;
		margin: 0;
	}

	.upload-hint {
		font-size: 0.75rem;
		color: #6b7280;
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
		background-color: #f9fafb;
		border: 1px solid #e5e7eb;
		border-radius: 0.5rem;
	}

	.upload-progress-item.error {
		background-color: #fef2f2;
		border-color: #fecaca;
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
		background-color: #e5e7eb;
		border-radius: 0.25rem;
		color: #9ca3af;
		flex-shrink: 0;
	}

	.progress-info {
		flex: 1;
		min-width: 0;
	}

	.progress-name {
		font-size: 0.875rem;
		font-weight: 500;
		color: #374151;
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
		color: #374151;
		background-color: white;
		border: 1px solid #d1d5db;
		border-radius: 0.25rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.retry-btn:hover {
		background-color: #f3f4f6;
	}

	@media (max-width: 1023px) {
		.retry-btn,
		.replace-btn {
			min-height: 44px;
		}
	}

	.progress-bar-container {
		height: 4px;
		background-color: #e5e7eb;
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
		color: #6b7280;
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
		background-color: #f3f4f6;
		cursor: grab;
	}

	.media-cell {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
	}

	.media-alt {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	.alt-label {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		font-size: 0.75rem;
		color: #6b7280;
	}

	.alt-input {
		width: 100%;
		padding: 0.25rem 0.5rem;
		font-size: 0.8125rem;
		border: 1px solid #e5e7eb;
		border-radius: 0.375rem;
		background-color: #fff;
		color: #111827;
	}

	.alt-input:focus {
		outline: 2px solid #111827;
		outline-offset: 1px;
	}

	.alt-status {
		min-height: 1rem;
		font-size: 0.75rem;
		color: #6b7280;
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
		font-size: 0.625rem;
		font-weight: 600;
		color: white;
		background-color: rgba(0, 0, 0, 0.6);
		border-radius: 0.25rem;
	}

	.media-badge.cover-badge {
		background-color: #3b82f6;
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
		background-color: rgba(255, 255, 255, 0.8);
		border-radius: 0.25rem;
		color: #6b7280;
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
		color: #374151;
		background-color: white;
		border: 1px solid #d1d5db;
		border-radius: 0.375rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.replace-btn:hover {
		background-color: #f9fafb;
		border-color: #9ca3af;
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
