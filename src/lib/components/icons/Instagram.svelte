<script lang="ts">
	// Lucide dropped its brand icons in 1.0. This is its last Instagram glyph
	// (lucide-svelte 0.562.0, ISC licence), drawn by Lucide's own Icon so it
	// takes the same props (size, class, strokeWidth…) as every other icon.
	import { Icon, type LucideIconNode, type LucideProps } from '@lucide/svelte';

	let props: LucideProps = $props();

	const iconNode: LucideIconNode[] = [
		['rect', { width: '20', height: '20', x: '2', y: '2', rx: '5', ry: '5' }],
		['path', { d: 'M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z' }],
		['line', { x1: '17.5', x2: '17.51', y1: '6.5', y2: '6.5' }],
	];
</script>

<Icon {...props} {iconNode} />
