<script lang="ts">
	import Modal from '#lib/components/ui/Modal.svelte';
	import type { LeaveGuard } from '#lib/utils/leave-guard.svelte.ts';

	let {
		guard,
		description = 'Les modifications non enregistrées seront perdues.',
	}: { guard: LeaveGuard; description?: string } = $props();
</script>

<span hidden {@attach (node: HTMLElement) => guard.drawnAt(node.parentElement!)}></span>
<Modal bind:isOpen={guard.asking} title="Quitter sans enregistrer ?" {description}>
	<div class="flex justify-end gap-3 mt-4">
		<button
			type="button"
			onclick={guard.stay}
			class="px-4 py-2 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors"
		>
			Rester
		</button>
		<button
			type="button"
			onclick={guard.leave}
			class="px-4 py-2 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-colors"
		>
			Quitter
		</button>
	</div>
</Modal>
