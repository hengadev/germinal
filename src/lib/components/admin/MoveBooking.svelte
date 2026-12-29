<script lang="ts">
	/**
	 * « Déplacer » on the page of a Reservation: the button, and the panel that moves the Guest to
	 * another time of the same meal. A full time is never refused, only said. After a refusal the
	 * page is read again and the panel stays with its sentence, even with nothing left to choose.
	 */
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { ArrowRightLeft } from '@lucide/svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SignIn from '#lib/components/admin/SignIn.svelte';
	import { focusPage, isAdrift, take } from '#lib/actions/focus-back.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import { moveNoticeFr, type GuestReach } from '#lib/utils/guest-notice.ts';
	import { placesLeftFr } from '#lib/utils/moves.ts';
	import type { MoveChoices } from '#lib/server/services/moves.ts';

	let {
		choices,
		guestName,
		quantity,
		reach,
		disabled = false,
		open = $bindable(false),
		onsuccess
	}: {
		/** Null when the Reservation cannot be moved: no button then. */
		choices: MoveChoices | null;
		guestName: string;
		/** How many seats they take. */
		quantity: number;
		reach: GuestReach;
		/** Another action of the page is on its way. */
		disabled?: boolean;
		open?: boolean;
		/** What the action answered. */
		onsuccess: (answer: Record<string, unknown>) => void;
	} = $props();

	const uid = $props.id();
	let opener = $state<HTMLButtonElement>();
	let panel = $state<HTMLFormElement>();
	let closer = $state<HTMLButtonElement>();

	let picked = $state<string | null>(null);
	const others = $derived(choices?.times.filter((time) => time.id !== choices.fromSeatingId) ?? []);
	const chosen = $derived(others.find((time) => time.id === picked));

	const move = sending({
		says: 'once',
		before: () => {
			if (chosen) return true;
			move.refuse('toSeatingId', 'Choisissez un horaire.');
			return false;
		},
		done: () => {
			open = false;
		},
		after: async (answer) => {
			onsuccess(answer);
			await tick();
			giveBack();
		},
		failed: async (problem) => {
			// The page was old: it is read again, and what was chosen stays if it is still offered.
			if (!problem.field) return;
			await refreshAll();
			await tick();
			if (!choices) closer?.focus();
		}
	});

	// With nothing left to choose, the panel stays only to say why the last try did nothing.
	const shown = $derived(open && (choices !== null || move.busy || move.refusalAt('toSeatingId') !== null || move.problem !== null));

	async function show() {
		// One other time only: it is chosen already. Never chosen again behind the Admin's back.
		picked = others.length === 1 ? others[0].id : null;
		move.clear();
		open = true;
		await tick();
		panel?.scrollIntoView?.({ block: 'nearest' });
		panel?.querySelector<HTMLInputElement>('input:checked, input[type="radio"]:enabled')?.focus({ preventScroll: true });
	}

	async function close() {
		if (move.busy) return;
		open = false;
		await tick();
		giveBack();
	}

	/** The keyboard to the button, or to the page when no time is left to move to: the button is gone too. */
	function giveBack() {
		if (!take(opener) && isAdrift()) focusPage();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') close();
	}
</script>

{#snippet room(seats: number | null, onSale: boolean)}
	{placesLeftFr(seats)}{#if !onSale}&nbsp;· hors&nbsp;vente{/if}
{/snippet}

{#if shown}
	<!-- Escape closes the panel, wherever the keyboard is in it. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<form
		bind:this={panel}
		method="POST"
		action="?/move"
		class="@container scroll-mb-24 rounded-lg border border-border-card p-4"
		aria-labelledby="{uid}-title"
		use:enhance={move.enhance}
		{onkeydown}
	>
		<div class="flex items-center justify-between gap-2">
			<h3 id="{uid}-title" class="text-sm font-semibold text-foreground">Déplacer</h3>
			<button
				bind:this={closer}
				type="button"
				onclick={close}
				class="-my-3 -mr-2 min-h-11 min-w-11 rounded-lg px-2 text-sm text-foreground-alt hover:text-foreground"
			>
				Fermer
			</button>
		</div>

		{#if choices}
			<input type="hidden" name="fromSeatingId" value={choices.fromSeatingId} />
			<fieldset id="{uid}-times" tabindex="-1" class="mt-4 min-w-0">
				<legend class="mb-1 text-sm text-foreground-alt">{choices.meal}</legend>
				{#each choices.times as time (time.id)}
					{@const present = time.id === choices.fromSeatingId}
					{@const after = time.seatsLeft === null ? null : time.seatsLeft - quantity}
					<label class="flex min-h-11 items-center gap-3 text-sm lg:min-h-9 {present ? 'text-foreground-alt' : 'cursor-pointer text-foreground'}">
						<input
							type="radio"
							name="toSeatingId"
							value={time.id}
							checked={chosen?.id === time.id}
							disabled={present}
							onchange={() => (picked = time.id)}
							class="size-4 shrink-0 accent-foreground"
						/>
						<span class="min-w-0 tabular-nums">
							<span class="font-semibold">{time.hour}</span>
							·
							{#if present}
								son heure actuelle
							{:else}
								{#if after !== null && after < 0}
									<!-- Both wordings hold the place: choosing moves nothing. -->
									{@const over = chosen?.id === time.id}
									<span class="inline-grid align-top *:[grid-area:1/1]">
										<span class={over ? 'invisible' : ''} aria-hidden={over || undefined}>{@render room(time.seatsLeft, time.onSale)}</span>
										<span class={over ? '' : 'invisible'} aria-hidden={!over || undefined}>{@render room(after, time.onSale)}</span>
									</span>
								{:else}
									{@render room(time.seatsLeft, time.onSale)}
								{/if}
							{/if}
						</span>
					</label>
				{/each}
			</fieldset>

			<p class="mt-2 text-sm break-words text-foreground-alt">{moveNoticeFr(reach, guestName)}</p>

			<SendButton
				busy={move.busy}
				doing="Déplacement…"
				{disabled}
				class="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-foreground px-2 py-2.5 text-sm font-medium text-background transition-colors hover:opacity-90"
			>
				{chosen ? `Déplacer à ${chosen.hour}` : 'Déplacer'}
			</SendButton>
		{/if}

		<FieldRefusal
			send={move}
			name="toSeatingId"
			of="{uid}-times"
			class="min-h-16 pt-2 text-xs leading-4 break-words @3xs:min-h-14 @md:min-h-10"
		>
			{#if move.problem}
				<span class="text-red-700 dark:text-red-300">
					{move.problem.text}
					{#if move.problem.signIn}
						<SignIn />
					{/if}
				</span>
			{/if}
		</FieldRefusal>

		{#if choices}
			<p class="text-xs text-foreground-alt">
				Pour un autre jour : annulez avec remboursement intégral, puis le client réserve à nouveau.
			</p>
		{/if}
	</form>
{:else if choices}
	<button
		bind:this={opener}
		type="button"
		onclick={show}
		{disabled}
		class="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border-input px-4 py-2.5 text-sm font-medium text-foreground-alt transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
	>
		<ArrowRightLeft size={18} aria-hidden="true" />
		Déplacer
	</button>
{/if}
