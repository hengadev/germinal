<!-- Draws a page under the toasts of the Staff layout, to read them and use what they offer. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import Toaster from '#lib/components/toast/Toaster.svelte';
	import { setToastContext } from '#lib/components/toast/state.svelte.ts';

	let { component: Drawn, ...props }: { component: Component<any>; [prop: string]: unknown } = $props();

	setToastContext();
</script>

<Drawn {...props} />

<Toaster />
