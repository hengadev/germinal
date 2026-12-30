<script lang="ts">
	/**
	 * The two alternative texts of one photo: saved as soon as a field is left. Not saved, what
	 * was typed stays, with why and « Réessayer ».
	 */
	import { untrack } from 'svelte';
	import type { Media } from '#lib/types/media.ts';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';

	type Alt = { altEn: string | null; altFr: string | null };

	let { media, onSaved }: { media: Media; onSaved: (alt: Alt) => void } = $props();

	const FIELDS = [
		{ key: 'altFr', label: 'Description de la photo, lue aux personnes aveugles', placeholder: 'Décrire l’image' },
		{ key: 'altEn', label: 'Description de la photo (anglais)', placeholder: 'Describe the image' }
	] as const;

	const stored = (of: Media) => ({ altFr: of.altFr ?? '', altEn: of.altEn ?? '' });
	// What the server has, and what the fields say.
	let saved = untrack(() => stored(media));
	let typed = $state(untrack(() => stored(media)));
	let justSaved = $state(false);

	// A field follows only a text that has changed on the server: reading the page again
	// must not take away what could not be saved.
	$effect(() => {
		const next = stored(media);
		untrack(() => {
			for (const { key } of FIELDS) if (next[key] !== saved[key]) saved[key] = typed[key] = next[key];
		});
	});

	const send = sending({
		says: 'text',
		// The reason of a refusal; beyond 500 it is written for whoever reads the logs.
		reason: (answer, status) => (status < 500 ? (answer as { message?: string }).message : undefined)
	});

	const changes = () =>
		Object.fromEntries(
			FIELDS.filter(({ key }) => typed[key].trim() !== saved[key].trim()).map(({ key }) => [key, typed[key].trim() || null])
		) as Partial<Alt>;

	async function save() {
		const body = changes();
		// One at a time: what is typed meanwhile leaves once the answer is there.
		if (send.busy || Object.keys(body).length === 0) return;
		justSaved = false;

		const done = (answer: Partial<Alt>) => {
			for (const key of Object.keys(body) as (keyof Alt)[]) saved[key] = body[key] ?? '';
			// The English may have been written from the French.
			if ('altFr' in body && !('altEn' in body) && typed.altEn.trim() === saved.altEn.trim()) {
				saved.altEn = typed.altEn = answer.altEn ?? '';
			}
			justSaved = true;
			onSaved({ altEn: saved.altEn || null, altFr: saved.altFr || null });
		};

		if (import.meta.env.VITE_USE_MOCK_DATA === 'true') return done(body);

		let again = false;
		await send.request<Partial<Alt>>(
			`/api/media/${media.id}`,
			{ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
			(answer) => {
				done(answer);
				again = true;
			}
		);
		if (again) await save();
	}
</script>

<div class="media-alt">
	{#each FIELDS as { key, label, placeholder } (key)}
		<label class="alt-label">
			<span>{label}</span>
			<input type="text" class="alt-input" maxlength="500" {placeholder} bind:value={typed[key]} onchange={save} />
		</label>
	{/each}
	<div class="alt-status">
		<p aria-live="polite">
			{#if send.busy}
				Enregistrement…
			{:else if send.problem}{:else if justSaved}
				Texte alternatif enregistré
			{:else if !typed.altFr.trim() || !typed.altEn.trim()}
				Texte alternatif manquant
			{/if}
		</p>
		{#if send.problem}
			<SendProblem problem={send.problem} place="" />
			<button type="button" class="alt-retry" aria-label="Réessayer d’enregistrer le texte alternatif" onclick={save}>
				Réessayer
			</button>
		{/if}
	</div>
</div>

<style>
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
		color: var(--muted-foreground);
	}

	.alt-input {
		width: 100%;
		padding: 0.25rem 0.5rem;
		font-size: 0.8125rem;
		border: 1px solid var(--border-input);
		border-radius: 0.375rem;
		background-color: var(--background);
		color: var(--foreground);
	}

	.alt-input:focus {
		outline: 2px solid var(--foreground);
		outline-offset: 1px;
	}

	.alt-status {
		min-height: 1rem;
		font-size: 0.75rem;
		color: var(--muted-foreground);
	}

	.alt-retry {
		margin-top: 0.25rem;
		padding: 0.25rem 0.5rem;
		font-size: 0.75rem;
		color: var(--foreground-alt);
		background-color: var(--background);
		border: 1px solid var(--border-input);
		border-radius: 0.25rem;
		cursor: pointer;
	}

	@media (max-width: 1023px) {
		.alt-retry {
			min-height: 44px;
		}
	}
</style>
