<script lang="ts">
	/**
	 * Issue 060/061 — l'état du réseau du portail Staff, sous le nom de l'app et donc
	 * sur toutes ses pages : « Hors ligne » avec l'âge de la copie du Jour stockée sur
	 * le téléphone, les arrivées en attente, les siennes ou à défaut celles d'un autre
	 * compte, qui ne partiront qu'avec lui, « Envoi… » pendant le renvoi, et
	 * « N à vérifier », qui ouvre la feuille des refus. Il prend la place de ce qui est
	 * écrit là le reste du temps : la page ne bouge pas quand il vient ou s'en va.
	 * Sur la page d'un événement, une nouvelle version s'y annonce aussi.
	 */
	import type { Snippet } from 'svelte';
	import { AlertTriangle, Clock, LoaderCircle, WifiOff } from '@lucide/svelte';
	import { page } from '$app/state';
	import NewVersion from '#lib/components/NewVersion.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { newVersion, reloadForNewVersion } from '#lib/pwa/new-version.svelte.ts';
	import { sayNoNetwork, serverAnswers } from '#lib/staff/offline/pages.ts';
	import { sendWaitingArrivals } from '#lib/staff/offline/send-arrivals.ts';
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
	const others = $derived(queueState.others.count);
	/** Whose they are: « de Sofiane », « d’Alma ». */
	const owner = $derived.by(() => {
		const { names } = queueState.others;
		const name = names.length > 1 ? 'autres personnes' : names[0] || 'une autre personne';
		return /^([aeiouàâäéèêëîïôöùûü]|y[^aeiouéè])/i.test(name) ? `d’${name}` : `de ${name}`;
	});
	const arrivals = (count: number) => (count === 1 ? 'arrivée' : 'arrivées');
	const theirs = $derived(`${others} ${arrivals(others)} ${owner} en attente`);
	const waiting = $derived(pending || others);
	const waits = $derived(!onlineState.online || waiting > 0 || queueState.sending);
	// Whatever has not reached the server comes first. The arrivals of another account cannot
	// leave now, and a page loaded again keeps them.
	const offersReload = $derived(
		newVersion.ready &&
			page.route.id === '/(staff)/staff/events/[id]' &&
			onlineState.online &&
			!queueState.sending &&
			pending === 0 &&
			conflicts === 0
	);

	/**
	 * The line holds in one row, on the smallest phone and in the menu of a computer. What does
	 * not fit is left to screen readers: « Hors ligne » first, which its icon says too, then the
	 * words beside « à vérifier ». A long name is cut.
	 */
	const line = $derived.by(() => {
		const parts: { text: string; shown: string }[] = [];
		// Side by side, two parts would lose the space at their edge.
		const add = (text: string, shown = '') => parts.push({ text: text.replace(/^ | $/g, '\u00a0'), shown });
		const besideRefusals = conflicts > 0;
		if (!onlineState.online) {
			if (waiting === 0) add('Hors ligne');
			else add('Hors ligne · ', pending > 0 && !besideRefusals ? 'max-[359px]:sr-only lg:sr-only' : 'sr-only');
		}
		if (waiting > 0) {
			add(String(waiting));
			add(` ${arrivals(waiting)}`, besideRefusals ? 'sr-only' : '');
			if (pending === 0) add(` ${owner}`, besideRefusals ? 'sr-only' : 'min-w-0 truncate');
			add(' en attente', besideRefusals ? 'max-[359px]:sr-only' : '');
			if (pending > 0 && others > 0) add(`, ${theirs}`, 'sr-only');
		} else if (copyLabel && !besideRefusals) add(` · copie de ${copyLabel}`);
		return parts;
	});

	const toast = getToastContext();
	async function reload() {
		// Loaded again without a server, the guest list would give way to the offline page.
		const ready = (await serverAnswers()) && (await sendWaitingArrivals());
		// With the session ended, loading the page asks to sign in, and the arrivals wait.
		if (ready && (ready.waiting === 0 || ready.signedOut)) reloadForNewVersion();
		else sayNoNetwork(toast);
	}

	const PILL =
		'inline-flex h-5 min-w-0 items-center gap-1.5 rounded bg-foreground px-1.5 text-xs font-semibold whitespace-nowrap text-background max-[343px]:gap-1 max-[343px]:px-1 max-[343px]:text-[11px]';
</script>

<!-- Always there, empty at rest: a screen reader then says what comes in. -->
<div role="status">
	{#if offersReload}
		<NewVersion onreload={reload} />
		{#if others > 0}<span class="sr-only">{theirs}</span>{/if}
	{:else if waits || conflicts > 0}
		<div class="flex h-5 items-center gap-1.5">
			{#if waits}
				<span class={PILL}>
					{#if queueState.sending}
						<LoaderCircle size={12} class="shrink-0 animate-spin" aria-hidden="true" />
						Envoi…
					{:else}
						{#if onlineState.online}<Clock size={12} class="shrink-0" aria-hidden="true" />
						{:else}<WifiOff size={12} class="shrink-0" aria-hidden="true" />{/if}
						<span class="flex min-w-0">{#each line as part (part.text)}<span class={part.shown}>{part.text}</span>{/each}</span>
					{/if}
				</span>
			{/if}
			{#if conflicts > 0}
				<!-- Its target covers the app's name too, for a thumb. -->
				<button
					type="button"
					onclick={onverify}
					class="{PILL} relative shrink-0 before:absolute before:inset-x-0 before:-top-6 before:bottom-0"
				>
					<AlertTriangle size={12} aria-hidden="true" />
					<span>{conflicts}&nbsp;<span class={waits ? 'max-[344px]:sr-only' : ''}>à vérifier</span></span>
				</button>
			{/if}
		</div>
	{/if}
</div>
{#if !offersReload && !waits && conflicts === 0}
	{@render children?.()}
{/if}
