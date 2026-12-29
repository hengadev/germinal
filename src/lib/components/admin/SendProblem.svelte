<script lang="ts">
	/**
	 * Under the button of a form: why the last try did nothing (`sending`). The place is there
	 * from the start, and holds one line more than it takes: that one falls in the padding of the
	 * card or of the window, which this has to end. Elsewhere, `place` says otherwise.
	 */
	import { SIGN_IN, type Problem } from '#lib/utils/sending.svelte.ts';

	let {
		problem,
		place = 'mt-2 -mb-4 min-h-15 sm:min-h-10'
	}: { problem: Problem | null; place?: string } = $props();
</script>

<p role="alert" class="text-sm leading-5 text-red-700 dark:text-red-300 {place}">
	{#if problem}
		{problem.text}
		{#if problem.signIn}
			<a href={SIGN_IN.href} target="_blank" rel="noopener" class="font-medium whitespace-nowrap underline underline-offset-2">{SIGN_IN.label}</a>
		{/if}
	{/if}
</p>
