<!-- A page with a title, a field and what asks for each kind of message. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';

	let { ondrawn }: { ondrawn?: () => void } = $props();

	const toast = getToastContext();
	onMount(() => ondrawn?.());
</script>

<h1>La page</h1>
<label for="nom">Nom</label>
<input id="nom" />
<button onclick={() => toast.success('Enregistré', 'La page est enregistrée.')}>Enregistrer</button>
<button onclick={() => toast.error('Refusé', 'Le nom est obligatoire.')}>Refuser</button>
