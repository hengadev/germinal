<!--
	The error page of the public site, in the visitor's language: under its menu, with only
	the pages that are always there, since nothing could be loaded to know the others.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import Navigation from '#lib/components/Navigation.svelte';
	import { followTrouble, retry, tryAgain } from './trouble.svelte.ts';

	const trouble = followTrouble();
	// A page that is not open to visitors does not exist for them.
	const texts = $derived(trouble.canRetry ? trouble.kind : 'missing');

	const PRIMARY =
		'inline-flex min-h-12 items-center justify-center bg-foreground px-6 text-sm font-medium text-background transition-colors hover:bg-foreground-alt disabled:opacity-60';
</script>

<svelte:head>
	<title>{$t(`errorPage.${texts}.title`)} | Germinal</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<Navigation hasSpotlightEvent={false} />

<main class="container mx-auto flex min-h-svh max-w-2xl flex-col justify-center px-4 py-32">
	<h1 class="font-serif text-3xl text-balance lg:text-5xl">{$t(`errorPage.${texts}.title`)}</h1>
	<p class="mt-5 text-base leading-relaxed text-foreground-alt lg:text-lg">{$t(`errorPage.${texts}.text`)}</p>

	<div class="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3">
		{#if trouble.canRetry}
			<button type="button" class="{PRIMARY} min-w-36" disabled={retry.trying} onclick={tryAgain}>
				{retry.trying ? $t('errorPage.retrying') : $t('errorPage.retry')}
			</button>
		{:else}
			<a class={PRIMARY} href="/">{$t('errorPage.home')}</a>
		{/if}
		{#if trouble.kind === 'broken'}
			<a class="inline-flex min-h-11 items-center text-sm text-foreground-alt underline underline-offset-4 hover:text-foreground" href="/">{$t('errorPage.home')}</a>
		{/if}
	</div>

	{#if trouble.canRetry}
		<!-- Its place is kept: nothing moves when it says something. -->
		<p class="mt-3 min-h-6 text-sm text-foreground-alt" role="status">{retry.failed ? $t('errorPage.stillNothing') : ''}</p>
	{/if}
</main>
