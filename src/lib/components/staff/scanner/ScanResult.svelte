<script lang="ts">
	/**
	 * Le résultat d'un scan (issue 018) : la caméra reste visible en dessous,
	 * la fiche du groupe glisse du bas de l'écran, à portée de pouce. Une
	 * fenêtre sur le scanner : annoncée au nom du groupe, le clavier sur
	 * « Faire entrer », et rendu à « Fermer le scanner » ensuite.
	 */
	import { enhance } from '$app/forms';
	import { fade, fly } from 'svelte/transition';
	import { ChefHat, Gift, LoaderCircle, Smartphone, TriangleAlert, UserCheck, X } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import type { ScanParty } from './types';
	import SheetMessage from '#lib/components/staff/SheetMessage.svelte';
	import { isMealExpected, serviceLabel } from '#lib/components/staff/arrivees/helpers.ts';
	import { wholeHours } from '#lib/utils/french-dates.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { countInSnapshot } from '#lib/staff/offline/snapshot-store.ts';
	import { keepArrival } from '#lib/staff/offline/arrival-queue.svelte.ts';
	import { markOffline } from '#lib/staff/offline/online-state.svelte.ts';
	import { holdTab, holdTabAbove } from '#lib/actions/hold-tab.ts';
	import { take } from '#lib/actions/focus-back.ts';

	let {
		eventId,
		party,
		offline,
		method = 'scan',
		onDone,
		onDismiss
	}: {
		eventId: string;
		party: ScanParty;
		/** Issue 060 : la fiche vient de la copie du téléphone, sans réseau. */
		offline?: boolean;
		/** By hand: the party was found by its name, in the phone's copy, and not by its Ticket. */
		method?: 'scan' | 'manual';
		onDone: (guests: number) => void;
		onDismiss: () => void;
	} = $props();

	const uid = $props.id();
	const toast = getToastContext();
	// The page that opens without a network has the scanner in it, and nothing to close.
	const overScanner = holdTabAbove(() => document.querySelector('[data-scanner-close], [data-scanner-search]'));
	const hold = $derived(method === 'scan' ? overScanner : holdTab);
	// Nobody to let in, or not from here: the way back to the camera.
	const takeEnter = (node: HTMLElement) => {
		if (!take(node.querySelector('[data-enter]'))) take(node.querySelector('[data-dismiss]'));
	};
	const arrived = $derived(party.arrived);
	const expected = $derived((party.quantity ?? 1) - arrived);
	const mealExpected = $derived(party.meal ? isMealExpected(party.meal, new Date()) : true);

	let stepper = $state(expected);
	let submitting = $state(false);
	let failure = $state<string | null>(null);
	// Id of the arrival attempt in progress (issue 059): a double tap or a
	// retried request with the same id counts once.
	let clientId = $state(crypto.randomUUID());

	// Issue 061: an arrival without network waits in the phone's queue and
	// counts straight away, for the next scan and on the party cards.
	function queueOffline(guests: number) {
		if (!party.id) return;
		void keepArrival(
			{ clientId, eventId, reservationId: party.id, guestName: party.guestName, guests, method },
			toast
		);
		clientId = crypto.randomUUID();
		onDone(guests);
	}
</script>

<!-- Motion (issue 033): the sheet slides up over a fading backdrop and
     slides back down on close. The transitions are global so they also run
     when Scanner removes the component. -->
<div
	class="fixed inset-0 z-[65] bg-foreground/25"
	transition:fade|global={{ duration: motion(200) }}
	aria-hidden="true"
></div>
<div
	{@attach hold}
	{@attach takeEnter}
	role="dialog"
	aria-modal="true"
	aria-labelledby="{uid}-name"
	tabindex="-1"
	onkeydown={(event) => {
		if (event.key !== 'Escape') return;
		// This sheet closes, not the scanner under it.
		event.stopPropagation();
		onDismiss();
	}}
	data-no-swipe
	class="fixed inset-x-0 bottom-0 z-[70] border-t-2 border-foreground bg-background shadow-[0_-8px_30px_rgb(0_0_0_/_0.25)]"
	transition:fly|global={{ y: 320, duration: motion(250), easing: cubicOut }}
>
	<div class="mx-auto max-w-lg px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
		<div class="mx-auto mb-3 h-1 w-10 rounded-full bg-border-card" aria-hidden="true"></div>

		<div class="flex items-start justify-between gap-4">
			<div class="min-w-0">
				<h2 id="{uid}-name" class="text-xl leading-snug font-semibold break-words text-foreground">
					{party.guestName}
				</h2>
				{#if party.meal && mealExpected}
					<p class="mt-1 text-2xl leading-snug font-semibold text-foreground tabular-nums">
						{serviceLabel(party.meal.service)} · {party.meal.time}
					</p>
				{:else if party.meal}
					<p class="mt-1.5 flex items-start gap-2 rounded-md border-2 border-amber-600 bg-amber-50 px-3 py-2 text-xl leading-snug font-semibold text-amber-900 tabular-nums dark:bg-amber-950 dark:text-amber-200">
						<TriangleAlert size={20} class="mt-1 shrink-0" aria-hidden="true" />
						{party.quantity === 1 ? 'Billet pour le' : 'Attendus au'} {serviceLabel(party.meal.service).toLowerCase()} de {wholeHours(party.meal.time)}
					</p>
				{/if}
				<p class="mt-1 text-sm text-muted-foreground tabular-nums">
					{arrived} / {party.quantity} arrivé{arrived === 1 ? '' : 's'}
				</p>
				<div class="mt-1.5 flex flex-wrap gap-1.5">
					{#if party.isComp}
						<span class="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-background px-2.5 text-sm font-semibold">
							<Gift size={14} aria-hidden="true" /> Offert
						</span>
					{:else if party.balance}
						<span class="inline-flex min-h-7 items-center rounded-md border border-foreground bg-background px-2.5 text-sm font-semibold tabular-nums">
							Reste sur place {party.balance}
						</span>
					{/if}
				</div>
			</div>
			<button
				data-dismiss
				type="button"
				onclick={onDismiss}
				aria-label={method === 'scan' ? 'Fermer et reprendre le scan' : 'Fermer'}
				class="min-h-11 min-w-11 rounded-full text-foreground hover:bg-muted"
			>
				<X size={20} aria-hidden="true" />
			</button>
		</div>

		{#if party.dietaryRequirements}
			<div class="mt-3 flex gap-2.5 rounded-md border border-foreground/80 px-3 py-2.5 text-sm text-foreground">
				<ChefHat size={16} class="mt-0.5 shrink-0" aria-hidden="true" />
				<p class="min-w-0 break-words">
					<span class="font-semibold">Régime&nbsp;:</span>
					{party.dietaryRequirements}
				</p>
			</div>
		{:else if party.dietaryDeclared}
			<div class="mt-3 flex gap-2.5 rounded-md border border-foreground/80 px-3 py-2.5 text-sm text-foreground">
				<ChefHat size={16} class="mt-0.5 shrink-0" aria-hidden="true" />
				<p class="font-semibold">Régime déclaré{#if offline}&nbsp;: voir la cuisine.{/if}</p>
			</div>
		{/if}

		{#if expected <= 0}
			<p
				class="mt-4 flex min-h-12 items-center justify-center rounded-lg border-2 border-foreground px-4 text-center text-base font-semibold text-foreground"
			>
				Tout le groupe est déjà entré.
			</p>
		{:else if offline}
			<!-- Issue 061 : hors ligne, l'arrivée attend le réseau dans la file
			     du téléphone, et compte tout de suite dans la copie du Jour. -->
			<p class="mt-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
				<Smartphone size={16} aria-hidden="true" />
				Données du téléphone · entrée en attente du réseau
			</p>
			{#if party.id}
				<form
					method="POST"
					class="mt-4 flex items-center gap-2"
					onsubmit={(event) => {
						event.preventDefault();
						queueOffline(stepper);
					}}
				>
					<input type="hidden" name="reservationId" value={party.id} />
					<input type="hidden" name="clientId" value={clientId} />
					<span class="inline-flex items-center rounded-lg border border-border-card">
						<button
							type="button"
							onclick={() => (stepper = Math.max(1, stepper - 1))}
							aria-label="Une personne de moins"
							class="min-h-12 px-4 text-lg font-semibold text-foreground hover:bg-muted">−</button
						>
						<input
							name="guests"
							type="number"
							inputmode="numeric"
							min="1"
							max={expected}
							bind:value={stepper}
							required
							class="w-14 border-x border-border-card bg-background py-2.5 text-center text-lg font-semibold tabular-nums text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
						/>
						<button
							type="button"
							onclick={() => (stepper = Math.min(expected, stepper + 1))}
							aria-label="Une personne de plus"
							class="min-h-12 px-4 text-lg font-semibold text-foreground hover:bg-muted">+</button
						>
					</span>
					<button
						data-enter
						type="submit"
						class="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background transition-colors hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
					>
						<UserCheck size={16} aria-hidden="true" />
						Faire entrer
					</button>
				</form>
			{:else}
				<p
						class="mt-3 flex min-h-12 items-center justify-center rounded-lg border-2 border-foreground/40 px-4 text-base font-semibold text-muted-foreground"
					>
					L'entrée demande le réseau
					</p>
			{/if}
		{:else}
		<div class="mt-3">
			<SheetMessage message={failure} />
		</div>
		<form
			method="POST"
			action={`/staff/events/${eventId}?/scanCheckIn`}
			class="flex items-center gap-2"
			use:enhance={({ formData }) => {
				submitting = true;
				failure = null;
				return async ({ result, update }) => {
					submitting = false;
					if (result.type === 'success') {
						// Arrivées shows the new count too.
						const guests = Number(formData.get('guests'));
						if (party.id) void countInSnapshot(eventId, party.id, result.data?.arrived as number | undefined);
						// The overlay scans from any staff page: refresh it in place
						// rather than move to the Event's page (SvelteKit 3 would).
						await update({ reset: false, navigate: false });
						onDone(guests);
						// A fresh attempt gets a fresh id.
						clientId = crypto.randomUUID();
					} else if (result.type === 'error' && party.id) {
						// No answer from the server: queue it with the same id — if it
						// was recorded after all, the replay is a duplicate (059).
						markOffline();
						queueOffline(Number(formData.get('guests')));
					} else if (result.type === 'redirect') {
						// The session has ended: to the login page.
						await update();
					} else {
						failure =
							result.type === 'failure'
								? ((result.data as { error?: string } | undefined)?.error ?? 'Une erreur est survenue.')
								: 'Une erreur est survenue.';
					}
				};
			}}
		>
			<input type="hidden" name="reservationId" value={party.id ?? ''} />
			<input type="hidden" name="clientId" value={clientId} />
			<span class="inline-flex items-center rounded-lg border border-border-card">
				<button
					type="button"
					onclick={() => (stepper = Math.max(1, stepper - 1))}
					aria-label="Une personne de moins"
					class="min-h-12 px-4 text-lg font-semibold text-foreground hover:bg-muted">−</button
				>
				<input
					name="guests"
					type="number"
					inputmode="numeric"
					min="1"
					max={expected}
					bind:value={stepper}
					required
					class="w-14 border-x border-border-card bg-background py-2.5 text-center text-lg font-semibold tabular-nums text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
				/>
				<button
					type="button"
					onclick={() => (stepper = Math.min(expected, stepper + 1))}
					aria-label="Une personne de plus"
					class="min-h-12 px-4 text-lg font-semibold text-foreground hover:bg-muted">+</button
				>
			</span>
			<button
				data-enter
				type="submit"
				disabled={submitting}
				aria-busy={submitting}
				class="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background transition-colors hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
			>
				{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
				{:else}<UserCheck size={16} aria-hidden="true" />{/if}
				Faire entrer
			</button>
		</form>
		{/if}
	</div>
</div>
