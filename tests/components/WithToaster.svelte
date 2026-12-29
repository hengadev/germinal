<!-- Draws a page under the toasts of the Staff layout, to read them and use what they offer. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import Toaster from '#lib/components/toast/Toaster.svelte';
	import { setToastContext } from '#lib/components/toast/state.svelte.ts';

	let { component: Drawn, errorsAtTop, ...props }: { component: Component<any>; errorsAtTop?: boolean; [prop: string]: unknown } = $props();

	setToastContext();
</script>

<Drawn {...props} />

<Toaster {errorsAtTop} />
