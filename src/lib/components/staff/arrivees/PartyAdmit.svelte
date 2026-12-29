<script lang="ts">
	/**
	 * « Faire entrer », the button the door uses most, and what it opens: how
	 * many are arriving, pre-filled with the Guests still expected. Once they
	 * are in, it is said aloud and the keyboard is on the next guest's button.
	 */
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { focusPage, followParty, isAdrift, take, takeOnCard } from '#lib/actions/focus-back.ts';
	import { sayArrival } from './arrival-said.svelte.ts';
	import { LoaderCircle, UserCheck } from '@lucide/svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { DayGuestParty } from '#lib/server/services/day-guest-list.ts';
	import { onlineState, markOffline } from '#lib/staff/offline/online-state.svelte.ts';
	import { keepArrival } from '#lib/staff/offline/arrival-queue.svelte.ts';
	import { countInSnapshot } from '#lib/staff/offline/snapshot-store.ts';
	import { guests as guestsLabel } from './helpers';
	import { showKeyboard } from './hold-place.ts';
	import { answered } from './party-answer.ts';
	import { ROW_BUTTON } from './party-actions.ts';

	let {
		party,
		expected,
		onadmitted
	}: {
		party: DayGuestParty;
		/** The Guests who have not arrived yet. */
		expected: number;
		onadmitted: () => void;
	} = $props();

	// One in each card of the list.
	const uid = $props.id();
	const toast = getToastContext();

	/** Some of them are already in: the button says how many are still expected. */
	const partly = $derived(party.quantity !== undefined && expected < party.quantity);

	let admitting = $state(false);
	let stepper = $state(0);
	let submitting = $state(false);
	// Id of the arrival attempt in progress (issue 059): a double tap or a
	// retried request with the same id counts once.
	let checkInClientId = $state(crypto.randomUUID());

	let admitButton = $state<HTMLButtonElement | null>(null);
	let confirmButton = $state<HTMLButtonElement | null>(null);

	// Each of the two buttons takes the place of the other. The keyboard follows: on a button,
	// never on the number, which would bring up the keyboard of a phone.
	async function openStepper() {
		stepper = Math.max(1, expected);
		admitting = true;
		await tick();
		take(confirmButton);
	}

	async function closeStepper() {
		admitting = false;
		await tick();
		take(admitButton);
	}

	/** Enter held down would open the next guest's button, then confirm it. */
	const once = (event: KeyboardEvent) => event.repeat && event.key === 'Enter' && event.preventDefault();

	/** The other parties of the list from this card on, then those above it, then this one. */
	function inTurn(card: Element | null): string[] {
		const cards = card?.closest('[data-arrivals]')?.querySelectorAll<HTMLElement>('[data-party-id]');
		const ids = [...(cards ?? [])].map((other) => other.dataset.partyId!);
		const next = ids.indexOf(party.id!) + 1;
		return [...ids.slice(next), ...ids.slice(0, next)];
	}

	async function handOn(name: string, guests: number, card: Element | null, order: string[]) {
		void sayArrival(name, guests);
		await tick();
		if (!isAdrift(card)) return;
		if (order.some((id) => takeOnCard(id, '[data-admit]'))) await showKeyboard();
		else focusPage();
	}

	// Issue 061: an arrival made without network goes to the phone's queue
	// and counts straight away, on screen and for the scanner.
	function queueOffline(guests: number, card: Element | null) {
		if (!party.id) return;
		const order = inTurn(card);
		const name = party.guestName ?? 'Réservation';
		void keepArrival(
			{
				clientId: checkInClientId,
				eventId: page.params.id ?? '',
				reservationId: party.id,
				guestName: party.guestName ?? null,
				guests,
				method: 'manual'
			},
			toast
		);
		admitting = false;
		onadmitted();
		checkInClientId = crypto.randomUUID();
		void handOn(name, guests, card, order);
	}
</script>

{#if admitting}
	<form
		method="POST"
		action="?/checkIn"
		class="flex min-w-60 basis-full flex-wrap items-center justify-end gap-2"
		use:enhance={({ cancel, formData, formElement }) => {
			const guests = Number(formData.get('guests'));
			const card = formElement.closest('[data-party-id]');
			// Issue 061: offline, the arrival waits in the phone's queue.
			if (!onlineState.online) {
				cancel();
				queueOffline(guests, card);
				return;
			}
			submitting = true;
			// Before the answer: a party that is all in leaves its place, and its name with it.
			const [name, order] = [party.guestName ?? 'Réservation', inTurn(card)];
			return async ({ result, update }) => {
				if (result.type === 'error') {
					submitting = false;
					// The request never got an answer: queue it with the same
					// id — if the server did record it, the replay is a duplicate.
					markOffline();
					queueOffline(guests, card);
					return;
				}
				if (result.type === 'success' && party.id) {
					void countInSnapshot(page.params.id ?? '', party.id, result.data?.arrived as number | undefined);
				}
				// Busy until the list is read again: nothing else reads it meanwhile.
				await answered(toast, party.guestName, result, update);
				submitting = false;
				admitting = false;
				if (result.type === 'success') {
					onadmitted();
					// A fresh attempt gets a fresh id.
					checkInClientId = crypto.randomUUID();
					await handOn(name, guests, card, order);
				} else if (result.type === 'failure' && party.id) {
					await followParty(party.id, card, '[data-admit]');
				}
			};
		}}
	>
		<input type="hidden" name="reservationId" value={party.id} />
		<input type="hidden" name="clientId" value={checkInClientId} />
		<label for="{uid}-guests" class="text-sm font-medium text-foreground">Entrées</label>
		<span class="inline-flex items-center rounded-lg border border-border-card">
			<button
				type="button"
				onclick={() => (stepper = Math.max(1, stepper - 1))}
				aria-label="Une personne de moins"
				class="min-h-11 px-3 text-lg font-semibold text-foreground hover:bg-muted"
			>−</button
			>
			<input
				id="{uid}-guests"
				name="guests"
				type="number"
				inputmode="numeric"
				min="1"
				max={expected}
				bind:value={stepper}
				required
				class="w-14 border-x border-border-card bg-background py-2 text-center text-lg font-semibold tabular-nums text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
			/>
			<button
				type="button"
				onclick={() => (stepper = Math.min(expected, stepper + 1))}
				aria-label="Une personne de plus"
				class="min-h-11 px-3 text-lg font-semibold text-foreground hover:bg-muted"
			>+</button
			>
		</span>
		<button
			bind:this={confirmButton}
			type="submit"
			onkeydown={once}
			disabled={submitting}
			aria-busy={submitting}
			class="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background transition-colors hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60"
		>
			{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
			{:else}<UserCheck size={16} aria-hidden="true" />{/if}
			Confirmer
		</button>
		<button
			type="button"
			onclick={closeStepper}
			class="min-h-11 rounded-lg px-3 text-base font-medium text-foreground-alt hover:text-foreground"
		>Fermer</button
		>
	</form>
{:else}
	<!-- With the number still expected, too long for one line of a small phone. -->
	<button
		bind:this={admitButton}
		data-admit
		type="button"
		onclick={openStepper}
		onkeydown={once}
		class="{ROW_BUTTON} border-foreground bg-foreground font-semibold text-background hover:bg-foreground/85 {partly ? 'max-[400px]:basis-full max-[400px]:whitespace-normal' : ''}"
		aria-label="Faire entrer {party.guestName}"
	>
		<UserCheck size={16} aria-hidden="true" />
		Faire entrer{partly ? ` (${guestsLabel(expected)} attendue${expected === 1 ? '' : 's'})` : ''}
	</button>
{/if}
