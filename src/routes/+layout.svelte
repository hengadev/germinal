<script lang="ts">
    import "../app.css";
    import { setupI18n } from '#lib/i18n/index.ts';
    import { isLoading, locale } from 'svelte-i18n';
    import { browser } from '$app/env';
    import { page } from '$app/state';
    import { onMount } from 'svelte';
    import Logo from '#lib/components/Logo.svelte';
    import LaunchScreen from '#lib/components/launch/LaunchScreen.svelte';

    let { children } = $props();

    setupI18n();

    // Update HTML lang attribute when locale changes
    $effect(() => {
        if (browser && $locale) {
            document.documentElement.lang = $locale;
        }
    });

    // The service worker: it keeps the site's files in the browser, and the page that says "Pas de
    // réseau" ready. On a new version it takes over and reloads the page by itself (`autoUpdate`).
    onMount(async () => {
        const { registerSW } = await import('virtual:pwa-register');
        registerSW({ immediate: true });
    });
</script>

{#if $isLoading}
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
