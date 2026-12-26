<script lang="ts">
	/**
	 * Issue 060/061 — l'état du réseau du portail Staff, sous le nom de l'app et donc
	 * sur toutes ses pages : « Hors ligne » avec l'âge de la copie du Jour stockée sur
	 * le téléphone, les arrivées en attente, « Envoi… » pendant le renvoi, et
	 * « N à vérifier », qui ouvre la feuille des refus. Il prend la place de ce qui est
	 * écrit là le reste du temps : la page ne bouge pas quand il vient ou s'en va.
	 */
	import type { Snippet } from 'svelte';
	import { AlertTriangle, LoaderCircle, WifiOff } from '@lucide/svelte';
	import { onlineState } from '#lib/staff/offline/online-state.svelte.ts';
	import { queueState } from '#lib/staff/offline/arrival-queue.svelte.ts';

	let { onverify, children }: { onverify: () => void; children?: Snippet } = $props();

	const copyLabel = $derived.by(() => {
		if (!onlineState.copyTakenAt) return null;
		const parts = new Intl.DateTimeFormat('fr-FR', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).formatToParts(new Date(onlineState.copyTakenAt));
		const hour = parts.find((p) => p.type === 'hour')?.value;
		const minute = parts.find((p) => p.type === 'minute')?.value;
		return hour && minute ? `${hour === '24' ? '00' : hour} h ${minute}` : null;
	});

	const pending = $derived(queueState.pending);
	const conflicts = $derived(queueState.conflicts.length);
	const waits = $derived(!onlineState.online || pending > 0 || queueState.sending);

	const PILL =
		'inline-flex h-5 items-center gap-1.5 rounded bg-foreground px-1.5 text-xs font-semibold whitespace-nowrap text-background';
</script>

<!-- Always there, empty at rest: a screen reader then says what comes in. -->
<div role="status">
	{#if waits || conflicts > 0}
		<div class="flex h-5 items-center gap-1.5">
			{#if waits}
				<span class={PILL}>
					{#if queueState.sending}
						<LoaderCircle size={12} class="animate-spin" aria-hidden="true" />
						Envoi…
					{:else if onlineState.online}
						<WifiOff size={12} aria-hidden="true" />
						{pending} en attente
					{:else}
						<WifiOff size={12} aria-hidden="true" />
						<!-- Next to « à vérifier », the number alone: both fit on a small phone. -->
						<span>Hors ligne{#if pending > 0}&nbsp;· {pending}<span class:sr-only={conflicts > 0}>&nbsp;en attente</span>{:else if copyLabel && conflicts === 0}&nbsp;· copie de {copyLabel}{/if}</span>
					{/if}
				</span>
			{/if}
			{#if conflicts > 0}
				<!-- Its target covers the app's name too, for a thumb. -->
				<button
					type="button"
					onclick={onverify}
					class="{PILL} relative before:absolute before:inset-x-0 before:-top-6 before:bottom-0"
				>
					<AlertTriangle size={12} aria-hidden="true" />
					<span>{conflicts}&nbsp;<span class="max-[344px]:sr-only">à vérifier</span></span>
				</button>
			{/if}
		</div>
	{/if}
</div>
{#if !waits && conflicts === 0}
	{@render children?.()}
{/if}
