<script lang="ts">
	// The Internal Notes (issue 039) of a past Event, at the end of its page.
	// Saved with `updateEvent`, which only touches the fields posted here.
	import { enhance } from '$app/forms';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { tabSaving, type EditorEvent } from './editor-forms';

	let { event }: { event: EditorEvent } = $props();

	const save = tabSaving(getToastContext(), 'Modifications enregistrées');
	let internalNotes = $state(event?.internalNotes ?? '');

	/** Back to the saved notes (« Annuler », issue 020). */
	export function restore() {
		internalNotes = event?.internalNotes ?? '';
	}
</script>

<form method="POST" action="?/updateEvent" use:enhance={save.enhance} class="space-y-4">
	<div>
		<label for="internalNotes" class="block text-sm font-medium text-foreground-alt mb-2">Notes internes</label>
		<textarea
			id="internalNotes"
			name="internalNotes"
			bind:value={internalNotes}
			rows="4"
			aria-describedby="internalNotesHint"
			placeholder="Contact du lieu, client, budget…"
			class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-y"
		></textarea>
		<p id="internalNotesHint" class="mt-1 text-xs text-muted-foreground">
			Visibles des seuls administrateurs : jamais montrées aux clients ni à l’équipe.
		</p>
	</div>
	<!-- Hidden on a Draft, which saves itself (issue 018). -->
	<div data-editor-save class="flex">
		<SendButton busy={save.busy} doing="Enregistrement…"
			class="sm:ml-auto px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
		>
			Enregistrer
		</SendButton>
	</div>
</form>
