<script lang="ts">
	/** « Supprimer la photo » : a saved photo goes at once, after this window has asked. */
	import { enhance } from '$app/forms';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import { reportOwnChange } from './editor-forms';

	/** `form`: that of the tab, whose editor is told that the Event has changed. */
	let { form }: { form: HTMLFormElement | undefined } = $props();

	const toast = getToastContext();
	let isOpen = $state(false);
	let photo = $state('');
	let answer: ((deleted: boolean) => void) | null = null;

	/** Whether the photo was deleted, once the window is closed. */
	export function ask(mediaId: string): Promise<boolean> {
		remove.clear();
		photo = mediaId;
		isOpen = true;
		return new Promise((resolve) => (answer = resolve));
	}

	function close(deleted = false) {
		answer?.(deleted);
		answer = null;
		isOpen = false;
	}
	// Closed by Escape or beside it: nothing was deleted.
	$effect(() => {
		if (!isOpen) close();
	});

	const remove = sending({
		says: 'button',
		refusal: 'Échec de la suppression',
		done: (data) => {
			reportOwnChange(form, { type: 'success', status: 200, location: '', data });
			toast.success('Succès', 'Photo supprimée');
			close(true);
			// The tab takes the photo away itself, and keeps what is not saved.
			return false;
		},
	});
</script>

<Modal bind:isOpen title="Supprimer la photo" description="Cette action est irréversible. La photo sera définitivement supprimée.">
	<form method="POST" action="?/deletePhoto" use:enhance={remove.enhance} data-editor-skip>
		<input type="hidden" name="mediaId" value={photo} />
		<div class="flex justify-end gap-3 mt-4">
			<button
				type="button"
				onclick={() => close()}
				class="px-4 py-2 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors"
			>
				Annuler
			</button>
			<SendButton
				busy={remove.busy}
				doing="Suppression…"
				class="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
			>
				Supprimer
			</SendButton>
		</div>
		<SendProblem problem={remove.problem} />
	</form>
</Modal>
