<script lang="ts">
	// Asked before the first date: only what the Admin picks goes on sale.
	import Modal from '#lib/components/ui/Modal.svelte';
	import { KINDS, MEAL, type Kind } from './programme.svelte';

	let { isOpen = $bindable(false), onanswer }: { isOpen?: boolean; onanswer: (kinds: Kind[]) => void } = $props();

	let picked: Kind[] = $state([]);
	$effect(() => {
		if (isOpen) picked = [];
	});

	const toggle = (kind: Kind) => (picked = picked.includes(kind) ? picked.filter((k) => k !== kind) : [...picked, kind]);
</script>

<Modal bind:isOpen title="Que servez-vous ?">
	<div class="grid grid-cols-2 gap-2">
		{#each KINDS as kind (kind)}
			<button
				type="button"
				aria-pressed={picked.includes(kind)}
				onclick={() => toggle(kind)}
				class="min-h-11 px-4 py-2.5 rounded-lg border font-medium cursor-pointer transition-colors {picked.includes(kind)
					? 'bg-foreground text-background border-foreground'
					: 'border-border-input text-foreground hover:bg-muted'}"
			>
				{MEAL[kind]}
			</button>
		{/each}
	</div>
	<div class="flex flex-wrap justify-end gap-3 mt-6">
		<button
			type="button"
			onclick={() => (isOpen = false)}
			class="min-h-11 px-6 py-2.5 rounded-lg border border-border-input text-foreground-alt font-medium cursor-pointer transition-colors hover:bg-muted"
		>
			Annuler
		</button>
		<button
			type="button"
			disabled={picked.length === 0}
			onclick={() => {
				onanswer(KINDS.filter((kind) => picked.includes(kind)));
				isOpen = false;
			}}
			class="min-h-11 px-6 py-2.5 rounded-lg bg-foreground text-background font-medium cursor-pointer hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
		>
			Ajouter
		</button>
	</div>
</Modal>
