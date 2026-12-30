<script lang="ts">
	/**
	 * What « Entrer », the button the door uses most, opens in the party's line: how many
	 * are arriving, pre-filled with the Guests still expected, and « Confirmer ». Once they
	 * are in, it is said aloud and the keyboard is on the next guest's button.
	 */
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { focusPage, followParty, isAdrift, takeOnCard } from '#lib/actions/focus-back.ts';
	import { sayArrival } from './arrival-said.svelte.ts';
	import { LoaderCircle, UserCheck } from '@lucide/svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { DayGuestParty } from '#lib/server/services/day-guest-list.ts';
	import { onlineState, markOffline } from '#lib/staff/offline/online-state.svelte.ts';
	import { keepArrival } from '#lib/staff/offline/arrival-queue.svelte.ts';
	import { countInSnapshot } from '#lib/staff/offline/snapshot-store.ts';
	import { showKeyboard } from './hold-place.ts';
	import { answered } from './party-answer.ts';
	import { ROW_BUTTON } from './party-actions.ts';
	import { Minus, Plus } from '@lucide/svelte';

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

	// Filled once, as the line opens: the list read again meanwhile does not change the answer.
	let stepper = $state(untrack(() => Math.max(1, expected)));
	let submitting = $state(false);
	// Id of the arrival attempt in progress (issue 059): a double tap or a
	// retried request with the same id counts once.
	let checkInClientId = $state(crypto.randomUUID());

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
		onadmitted();
		checkInClientId = crypto.randomUUID();
		void handOn(name, guests, card, order);
	}
</script>

<!-- Its parts stand in the line of the party's buttons: « Confirmer » beside « Marquer réglé ». -->
<form
	method="POST"
	action="?/checkIn"
	class="contents"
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
			if (result.type === 'success') {
				onadmitted();
				// A fresh attempt gets a fresh id.
				checkInClientId = crypto.randomUUID();
				await handOn(name, guests, card, order);
			} else if (result.type === 'failure' && party.id) {
				await followParty(party.id, card, '[data-confirm]', '[data-admit]');
			}
		};
	}}
>
	<input type="hidden" name="reservationId" value={party.id} />
	<input type="hidden" name="clientId" value={checkInClientId} />
	<div class="flex basis-full items-center justify-between gap-3">
		<label for="{uid}-guests" class="text-base text-foreground">Combien entrent&nbsp;?</label>
		<span class="inline-flex items-center gap-1">
			<button
				type="button"
				onclick={() => (stepper = Math.max(1, stepper - 1))}
				aria-label="Une personne de moins"
				class="flex size-11 items-center justify-center rounded-full bg-background text-foreground transition-colors hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
			>
				<Minus size={18} aria-hidden="true" />
			</button>
			<input
				id="{uid}-guests"
				name="guests"
				type="number"
				inputmode="numeric"
				min="1"
				max={expected}
				bind:value={stepper}
				required
				class="h-11 w-12 [appearance:textfield] rounded-full border-0 bg-transparent p-0 text-center text-3xl font-medium tabular-nums text-foreground focus:ring-2 focus:ring-foreground focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
			/>
			<button
				type="button"
				onclick={() => (stepper = Math.min(expected, stepper + 1))}
				aria-label="Une personne de plus"
				class="flex size-11 items-center justify-center rounded-full bg-background text-foreground transition-colors hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
			>
				<Plus size={18} aria-hidden="true" />
			</button>
		</span>
	</div>
	<button
		data-confirm
		type="submit"
		onkeydown={once}
		disabled={submitting}
		aria-busy={submitting}
		class="{ROW_BUTTON} border-foreground bg-foreground font-semibold text-background hover:bg-foreground/85"
	>
		{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
		{:else}<UserCheck size={16} aria-hidden="true" />{/if}
		Confirmer
	</button>
</form>
