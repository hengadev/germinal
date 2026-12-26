<!--
	The last error page: for an address that no page answers, and for a page whose data never
	came, since SvelteKit then shows this one, never the one of the app. It serves the three
	sites, and knows nothing but the address and the status.
-->
<script lang="ts">
	import { page } from '$app/state';
	import AppWithoutMenu from '#lib/components/error/AppWithoutMenu.svelte';
	import PublicError from '#lib/components/error/PublicError.svelte';
	import { appAt } from '#lib/page-error.ts';

	const app = $derived(appAt(page.url));
</script>

{#if app}
	<AppWithoutMenu {app} />
{:else}
	<PublicError />
{/if}
