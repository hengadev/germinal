<script lang="ts">
	// Outside the form of the tab: a form cannot hold another.
	import { enhance } from '$app/forms';
	import type { SeatingClosing } from './seating-closing.svelte.ts';

	let { closing }: { closing: SeatingClosing } = $props();
</script>

{#each Object.values(closing.forms) as form (form.id)}
	<!-- Not one of the tab’s own: the editor neither saves it nor counts its changes. -->
	<form id={form.id} data-editor-skip method="POST" action={form.action} use:enhance={form.send.enhance}></form>
{/each}
