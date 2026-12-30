<script lang="ts">
	// « ← Retour », the way back of every page of the Admin that has one: to the page one came
	// from, as it was left, and to the list of this page (`href`) when it was opened from
	// outside. A link either way: what must be asked before leaving is asked.
	import { on } from 'svelte/events';
	import { stepsBack } from '#lib/utils/way-back.ts';

	let {
		href,
		compact = false,
	}: {
		href: string;
		/** On a phone or a tablet, the arrow alone: it is beside the title. */
		compact?: boolean;
	} = $props();

	// One return at a time: a second tap before the page changes would go two back.
	let going = false;

	// On the link itself, so that it comes before the router reads the click.
	function goBack(link: HTMLAnchorElement) {
		return on(link, 'click', (event) => {
			if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const steps = stepsBack();
			if (!steps) return;
			event.preventDefault();
			if (going) return;
			going = true;
			history.go(-steps);
		});
	}
</script>

<svelte:window onpopstate={() => (going = false)} />

<a
	{href}
	{@attach goBack}
	class="mb-2 -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-foreground-alt hover:text-foreground lg:min-h-9 {compact
		? 'max-lg:mb-0 max-lg:-ml-3 max-lg:size-11 max-lg:shrink-0 max-lg:justify-center max-lg:text-xl max-lg:text-foreground'
		: ''}"
>
	<span aria-hidden="true">←</span> <span class={compact ? 'max-lg:sr-only' : ''}>Retour</span>
</a>
