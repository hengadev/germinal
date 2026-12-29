<script lang="ts">
	// « Dupliquer » (issue 046): asks for the copy's Days first — the Days
	// picker, each new Day pre-ticked with the meals the source serves —
	// then creates the Draft « Copie de … » and opens it. Used by the
	// Events list and the Event page; both post to the list's action.
	import { enhance } from '$app/forms';
	import Modal from '#lib/components/ui/Modal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import DaysServicesPicker, { type PickedDay, type PickerServiceKind } from './DaysServicesPicker.svelte';
	import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';

	let {
		isOpen = $bindable(false),
		eventId,
		eventTitle,
		servedKinds = [],
		timeZone = DEFAULT_EVENT_TIME_ZONE,
	}: {
		isOpen?: boolean;
		eventId: string | null;
		eventTitle: string;
		/** The meals the source serves, pre-ticked on each new Day. */
		servedKinds?: PickerServiceKind[];
		timeZone?: string;
	} = $props();

	let days: PickedDay[] = $state([]);
	const duplicate = sending({
		says: 'once',
		refusal: 'La duplication de l’événement a échoué.',
		// Closed first: the page of the copy opens without a window over it.
		leaving: () => {
			isOpen = false;
		},
	});

	// Each opening starts from no Day picked.
	$effect(() => {
		if (isOpen) {
			days = [];
			duplicate.clear();
		}
	});
</script>

<Modal
	bind:isOpen
	title="Dupliquer l’événement"
	description="Choisissez les jours de la copie de « {eventTitle} ». Elle reprend les textes, le lieu, les menus, les tarifs, la façon de payer, la politique de remboursement et le programme ; chaque déjeuner et dîner reçoit les séances du premier déjeuner ou dîner de l’original. La copie est un brouillon, sans visuels, photos, réservations, codes promo, tâches ni équipe."
>
	<form method="POST" action="/admin/events?/duplicateEvent" use:enhance={duplicate.enhance} class="space-y-6">
		<input type="hidden" name="id" value={eventId ?? ''} />
		<DaysServicesPicker bind:days idPrefix="duplicate-days" {timeZone} defaultKinds={servedKinds} />

		<div class="flex w-full justify-end gap-3">
			<button
				type="button"
				onclick={() => (isOpen = false)}
				class="px-6 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium"
			>
				Annuler
			</button>
			<SendButton busy={duplicate.busy} disabled={days.length === 0} doing="Duplication…"
				class="px-6 py-2.5 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium"
			>
				Créer la copie
			</SendButton>
		</div>
		<SendProblem problem={duplicate.problem} place="-mt-4 -mb-4 min-h-15 sm:min-h-10" />
	</form>
</Modal>
