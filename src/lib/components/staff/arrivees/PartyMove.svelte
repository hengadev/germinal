<script lang="ts">
	/**
	 * « Déplacer » (issue 022): the other Seatings of the same Service on the
	 * same Day — same menu, same price, nothing to pay changes. The Guest is
	 * told by email, so the hour chosen is asked about once before it leaves.
	 */
	import { enhance, type ActionResult } from '$app/forms';
	import { slide } from 'svelte/transition';
	import { ArrowRightLeft, LoaderCircle } from '@lucide/svelte';
	import { cubicOut, motion, prefersReducedMotion } from '#lib/components/staff/motion.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { DayGuestParty, DayGuestSeating } from '#lib/server/services/day-guest-list.ts';
	import { seatingTime, seatsLeftLabel } from './helpers';
	import { answered } from './party-answer.ts';
	import { followParty } from '#lib/actions/focus-back.ts';

	let {
		party,
		from,
		targets,
		timeZone,
		onclose
	}: {
		party: DayGuestParty;
		/** The hour it is booked at now, « 19 h 00 ». */
		from: string;
		targets: DayGuestSeating[];
		timeZone?: string;
		onclose: () => void;
	} = $props();

	const toast = getToastContext();
	const name = $derived(party.guestName ?? 'cette réservation');
	const hour = (seating: DayGuestSeating) => (timeZone ? seatingTime(seating, timeZone) : '');

	/** An hour in a sentence: never cut between two lines. */
	const whole = (time: string) => time.replaceAll(' ', '\u00a0');

	let toId = $state<string | null>(null);
	const to = $derived(targets.find((target) => target.id === toId));
	let sending = $state(false);

	/** Where the party now is, and whether the Guest knows it. */
	function say(result: Extract<ActionResult, { type: 'success' }>, name: string, time: string) {
		const title = 'Réservation déplacée';
		const place = `${name} est à ${time}.`;
		const email = result.data?.email;
		if (email === 'failed') toast.warning(title, `${place} L’email n’est pas parti.`, 10_000);
		else toast.success(title, email === 'sent' ? `${place} Email envoyé.` : place);
	}

	// Closed, or moved: the keyboard goes back to the ⋮ of the card, or to the button of a card without one.
	const BACK = ['[data-party-menu]', '[data-action="Déplacer"]'];

	function close(card: Element | null) {
		const id = party.id!;
		onclose();
		void followParty(id, card, ...BACK);
	}

	/** What was tapped has gone: the keyboard and the screen reader go on from here. */
	const focus = (element: HTMLElement) => element.focus({ preventScroll: true });

	const BUTTON =
		'inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-base font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60';
</script>

<!-- Opened from the ⋮ of a card low on the screen, it would be under the bottom bar. -->
<div
	class="mt-3 scroll-mb-24 border-t border-border-card pt-3"
	transition:slide={{ duration: motion(200), easing: cubicOut }}
	onintroend={(event) =>
		event.currentTarget.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}
>
	{#if to}
		<form
			method="POST"
			action="?/move"
			use:enhance={() => {
				sending = true;
				// The card leaves for its new place, and its names with it.
				const [who, time, id] = [name, hour(to), party.id!];
				return async ({ result, update }) => {
					if (result.type === 'success') say(result, who, time);
					await answered(toast, party.guestName, result, update);
					sending = false;
					if (result.type === 'success') {
						onclose();
						// The card is drawn anew under its new hour, unless that hour is not on screen.
						await followParty(id, null, ...BACK);
					}
					// Refused, the other Seatings can still be chosen.
					else if (result.type === 'failure') toId = null;
				};
			}}
		>
			<input type="hidden" name="reservationId" value={party.id} />
			<input type="hidden" name="toSeatingId" value={to.id} />
			<p class="text-sm font-medium text-foreground outline-none" tabindex="-1" {@attach focus}>
				Déplacer {name} de {whole(from)} à {whole(hour(to))}&nbsp;?{party.hasEmail ? ' Un email lui sera envoyé.' : ''}
			</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<button
					type="submit"
					disabled={sending}
					aria-busy={sending}
					class="{BUTTON} bg-foreground text-background hover:bg-foreground/85"
				>
					{#if sending}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
					{:else}<ArrowRightLeft size={16} aria-hidden="true" />{/if}
					Déplacer
				</button>
				<button
					type="button"
					disabled={sending}
					onclick={() => (toId = null)}
					class="{BUTTON} border border-border-card text-foreground hover:bg-muted"
				>
					Annuler
				</button>
			</div>
		</form>
	{:else}
		<p class="text-sm font-medium text-foreground outline-none" tabindex="-1" {@attach focus}>Déplacer vers&nbsp;:</p>
		<div class="mt-2 flex flex-wrap gap-2">
			{#each targets as target (target.id)}
				{@const left = seatsLeftLabel(target)}
				<button
					type="button"
					onclick={() => (toId = target.id)}
					class="{BUTTON} border border-foreground bg-background py-1 text-left text-foreground hover:bg-muted"
				>
					{hour(target)}{left ? ` · ${left}` : ''}
				</button>
			{/each}
			<button
				type="button"
				onclick={(event) => close(event.currentTarget.closest('[data-party-id]'))}
				class="{BUTTON} text-foreground-alt hover:text-foreground">Fermer</button
			>
		</div>
	{/if}
</div>
