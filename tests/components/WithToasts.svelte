<!-- Draws a component as the admin and staff layouts do: with toasts to ask for, and to read. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { setToastContext } from '#lib/components/toast/state.svelte.ts';

	let { component: Drawn, ...props }: { component: Component<any>; [prop: string]: unknown } = $props();

	const toast = setToastContext();
</script>

<Drawn {...props} />

<ul aria-label="toasts">
	{#each toast.toasts as shown (shown.id)}
		<li aria-label={shown.title}>{shown.message || shown.title}</li>
	{/each}
</ul>
