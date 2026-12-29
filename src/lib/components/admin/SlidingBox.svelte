<!--
	The box of a table: it slides when the table is wider than the room, and the side where more
	is hidden fades, so that it is seen. It takes a place in the order of the keyboard, with a
	name, only while it really slides.

	`class` is for the frame (border, `hidden lg:block`), `scrollerClass` for what slides
	(`@container`). The fades are over the content, never in the way of a click.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';

	interface Props {
		/** What the box holds, « Réservations »: its name while it slides. */
		label: string;
		class?: string;
		scrollerClass?: string;
		children: Snippet;
	}

	let { label, class: frame = '', scrollerClass = '', children }: Props = $props();

	let slides = $state(false);
	let before = $state(false);
	let after = $state(false);

	const watch: Attachment<HTMLElement> = (box) => {
		const measure = () => {
			// A pixel of difference comes from the rounding of a zoomed page.
			const hidden = box.scrollWidth - box.clientWidth;
			slides = hidden > 1;
			before = slides && box.scrollLeft > 1;
			after = slides && box.scrollLeft < hidden - 1;
		};
		const sizes = new ResizeObserver(measure);
		sizes.observe(box);
		for (const child of box.children) sizes.observe(child);
		box.addEventListener('scroll', measure, { passive: true });
		measure();
		return () => {
			sizes.disconnect();
			box.removeEventListener('scroll', measure);
		};
	};
</script>

<div class="relative overflow-hidden {frame}">
	<!-- `relative`: a text for screen readers placed out of the flow stays inside the box. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		{@attach watch}
		role={slides ? 'region' : undefined}
		aria-label={slides ? label : undefined}
		tabindex={slides ? 0 : undefined}
		class="relative overflow-x-auto scroll-px-8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground {scrollerClass}"
	>
		{@render children()}
	</div>
	{#if before}
		<div data-fade="left" aria-hidden="true" class="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-linear-to-r from-background to-transparent"></div>
	{/if}
	{#if after}
		<div data-fade="right" aria-hidden="true" class="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-linear-to-l from-background to-transparent"></div>
	{/if}
</div>
