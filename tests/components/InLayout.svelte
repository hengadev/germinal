<!-- Draws a layout around a page that asks for toasts, as those of the apps do. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import PageOfTests from './PageOfTests.svelte';

	let { layout: Layout, data, ondrawn }: { layout: Component<any>; data: unknown; ondrawn?: () => void } = $props();
</script>

<Layout {data}>
	<PageOfTests {ondrawn} />
</Layout>
