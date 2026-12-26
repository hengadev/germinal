<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import EventEditor from './EventEditor.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<!-- One editor per Event. SvelteKit keeps this page when it goes from one Event to
     another (« Dupliquer » opens the copy, then Back), and the editor's tabs read what
     is saved once, when they are created: they would show, then save, the other Event. -->
{#key data.event.id}
	<EventEditor {data} {form} />
{/key}
