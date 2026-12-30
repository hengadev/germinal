<script lang="ts">
	// Under the times of a meal: who waits for them, which are closed to bookings, « Rouvrir »,
	// and « Fermer aux réservations » once the Days are named (or there is only one).
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import WaitingLink from '#lib/components/admin/WaitingLink.svelte';
	import { plain } from '#lib/utils/french-dates.ts';
	import { frClock, frDay, type Kind } from './programme.svelte';
	import { closedSentence, getSeatingClosing } from './seating-closing.svelte.ts';

	let { kind, dates }: { kind: Kind; dates: string[] } = $props();

	const uid = $props.id();
	const closing = getSeatingClosing();

	const rows = $derived(closing?.rows(dates, kind) ?? []);
	const scope = $derived(dates.length || (closing?.days().length ?? 0));
	// Across a whole programme there would be a button for every Day.
	const offers = $derived(dates.length > 0 || scope === 1);
	const shown = $derived(rows.filter((row) => row.closedAt || row.waiting > 0 || (offers && !row.ended)));

	const BUTTON =
		'min-h-11 lg:min-h-9 px-3 py-1.5 text-sm font-medium rounded-lg border border-border-input hover:bg-muted cursor-pointer';
</script>

{#if shown.length > 0}
	<ul class="mt-3 space-y-2">
		{#each shown as row (row.id)}
			{@const when = `${scope > 1 ? `${frDay(row.date)}, ` : ''}${frClock(row.start)}`}
			<li class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<p id="{uid}-{row.id}" class="min-w-0 text-sm text-foreground">
					<span class="font-semibold tabular-nums first-letter:uppercase">{when}</span>
					{#if row.closedAt}
						<span class="block text-foreground-alt">{closedSentence(row.closedAt, row.closedBy)}</span>
					{/if}
				</p>
				{#if row.waiting > 0}
					<span class="text-sm"><WaitingLink seatingId={row.id} waiting={row.waiting} /></span>
				{/if}
				{#if closing && (row.closedAt || (offers && !row.ended))}
					{@const form = row.closedAt ? 'reopen' : 'close'}
					<SendButton
						form={closing.forms[form].id}
						name="seatingId"
						value={row.id}
						data-closing={row.id}
						aria-describedby="{uid}-{row.id}"
						busy={closing.busy(form, row.id)}
						doing={row.closedAt ? 'Réouverture…' : 'Fermeture…'}
						class={BUTTON}
					>
						{row.closedAt ? 'Rouvrir' : 'Fermer aux réservations'}
					</SendButton>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
{#if !offers && rows.some((row) => !row.closedAt && !row.ended)}
	<p class="mt-2 text-xs text-muted-foreground">Pour fermer une séance, touchez son jour sur le calendrier.</p>
{/if}
