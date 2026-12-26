<!--
	What Admin and Staff show in place of a page that cannot open: what happened, in plain
	French, and a way on. The error pages of the two apps draw it inside their menu, the one
	at the root draws it alone (AppWithoutMenu.svelte).
-->
<script lang="ts">
	import { page } from '$app/state';
	import type { BackOfficeApp, PageTrouble } from '#lib/page-error.ts';
	import { followTrouble, retry, tryAgain } from './trouble.svelte.ts';

	let { app }: { app: BackOfficeApp } = $props();

	const APPS = {
		admin: { name: 'Germinal Admin', home: '/admin', back: 'Retour au tableau de bord' },
		// The list, as in the menu: /staff alone may open the evening under way.
		staff: { name: 'Germinal Staff', home: '/staff?liste', back: 'Retour à mes événements' }
	};
	const { name, home, back } = $derived(APPS[app]);

	const TEXTS: Record<PageTrouble, { title: string; text: string }> = {
		missing: {
			title: 'Cette page n’existe pas ou plus',
			text: 'Le lien est peut-être ancien, ou ce qu’il montrait a été supprimé.'
		},
		refused: {
			title: 'Vous n’avez pas accès à cette page',
			text: 'Demandez à un administrateur de vous y donner accès.'
		},
		signedOut: {
			title: 'Votre session a expiré',
			text: 'Votre dernière action n’a pas été enregistrée. Reconnectez-vous, puis recommencez.'
		},
		offline: {
			title: 'Pas de réseau',
			text: 'Cette page s’ouvrira quand il sera revenu.'
		},
		broken: {
			title: 'Un problème est survenu',
			text: 'Réessayez dans un instant.'
		}
	};

	const trouble = followTrouble();
	// The one page that Staff members are refused is an Event they do not work on.
	const { title, text } = $derived(
		trouble.kind === 'refused' && app === 'staff'
			? { title: 'Vous n’êtes pas affecté·e à cet événement', text: 'Un administrateur peut vous y affecter.' }
			: TEXTS[trouble.kind]
	);

	const PRIMARY =
		'inline-flex min-h-11 items-center justify-center rounded-lg bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-60';
</script>

<svelte:head>
	<title>{title} | {name}</title>
</svelte:head>

<div class="mx-auto max-w-lg text-center">
	<h1 class="text-2xl font-bold text-balance text-foreground lg:text-3xl">{title}</h1>
	<p class="mt-2 text-foreground-alt text-balance">{text}</p>

	<div class="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
		{#if trouble.canRetry}
			<button type="button" class="{PRIMARY} min-w-32" disabled={retry.trying} onclick={tryAgain}>
				{retry.trying ? 'Un instant…' : 'Réessayer'}
			</button>
		{:else if trouble.kind === 'signedOut'}
			<!-- The server leads to the login page, and from there back here. -->
			<a class={PRIMARY} href={page.url.pathname + page.url.search} data-sveltekit-reload>Se connecter</a>
		{:else}
			<a class={PRIMARY} href={home}>{back}</a>
		{/if}
		{#if trouble.kind === 'broken'}
			<a class="inline-flex min-h-11 items-center text-sm text-foreground-alt underline underline-offset-4 hover:text-foreground" href={home}>{back}</a>
		{/if}
	</div>

	{#if trouble.canRetry}
		<!-- Its place is kept: nothing moves when it says something. -->
		<p class="mt-2 min-h-5 text-sm text-foreground-alt" role="status">
			{retry.failed ? 'Toujours pas de réponse.' : ''}
		</p>
	{/if}
</div>
