<script lang="ts">
    import "../app.css";
    import { setupI18n } from '#lib/i18n/index.ts';
    import { isLoading, locale } from 'svelte-i18n';
    import { browser } from '$app/env';
    import { afterNavigate } from '$app/navigation';
    import { notePage } from '#lib/utils/way-back.ts';
    import { page } from '$app/state';
    import { onMount } from 'svelte';
    import Logo from '#lib/components/Logo.svelte';
    import LaunchScreen from '#lib/components/launch/LaunchScreen.svelte';
    import { reloadIfReady, versionReady } from '#lib/pwa/new-version.svelte.ts';
    import { fixedLang } from '#lib/utils/page-lang.ts';

    let { children } = $props();

    setupI18n();

    // The language that the page shows: the visitor's on the public site, the page's own elsewhere.
    const lang = $derived(fixedLang(page.route.id, page.url));
    $effect(() => {
        // Read on every page: svelte-i18n writes its own locale there each time it changes.
        const visitors = $locale;
        const shown = lang ?? visitors;
        if (browser && shown) {
            document.documentElement.lang = shown;
        }
    });

    // The login and the password pages hold no translated text: they do not wait for any. Their
    // error page may be the public site's, which does.
    const waits = $derived($isLoading && (!page.route.id?.startsWith('/(auth)/') || Boolean(page.error)));

    // The service worker: it keeps the site's files in the browser, and the page that says "Pas de
    // réseau" ready. A new version takes over at once (`autoUpdate`), in every open tab; the page
    // is only told, so that nothing typed is lost.
    onMount(async () => {
        const { registerSW } = await import('virtual:pwa-register');
        registerSW({ immediate: true, onNeedReload: versionReady });
    });

    // Where « ← Retour » may lead (way-back).
    afterNavigate(notePage);

    // The next change of page brings the new version. A change of the address on the same page,
    // as a search box or a tab writes it, is not one.
    afterNavigate(({ from, to, shallow }) => {
        if (!shallow && from && from.url.pathname !== to?.url.pathname) reloadIfReady();
    });
</script>

<!-- What a page of Admin or Staff names, for app.html to hide it once signed out. -->
<svelte:head>
    {#if page.data.signedInMark}
        <meta name="germinal-signed-in" content={page.data.signedInMark} />
    {/if}
</svelte:head>

{#if waits}
    <div class="flex items-center justify-center min-h-screen">
        <Logo class="block h-6 w-auto animate-fade-pulse" />
    </div>
{:else}
    {@render children()}
{/if}

<!-- The Admin and Staff apps' launch screen. Here and not in their layouts: in the browser the
     texts load after the server's page has arrived, so the block above swaps that page for the
     logo and back. Beside it, the launch screen stays in place over the swap, and leaves once
     the texts are there and the page is back. -->
<LaunchScreen screen={page.data.launchScreen} ready={browser && !$isLoading} />
