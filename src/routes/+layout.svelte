<script lang="ts">
    import "../app.css";
    import { setupI18n } from '#lib/i18n/index.ts';
    import { isLoading, locale, t } from 'svelte-i18n';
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

    let showBanner = $state(false);
    let bannerMessage = $state('');
    let updateServiceWorker: ((reloadPage?: boolean) => void) | undefined;
    let needRefreshValue = $state(false);

    onMount(async () => {
        const { useRegisterSW } = await import('virtual:pwa-register/svelte');
        const { offlineReady, needRefresh, updateServiceWorker: _update } = useRegisterSW();
        updateServiceWorker = _update;

        offlineReady.subscribe((ready) => {
            if (ready) {
                bannerMessage = $t('pwa.offlineReady');
                showBanner = true;
                setTimeout(() => { showBanner = false; }, 4000);
            }
        });

        needRefresh.subscribe((refresh) => {
            needRefreshValue = refresh;
            if (refresh) {
                bannerMessage = $t('pwa.newVersion');
                showBanner = true;
            }
        });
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

{#if browser && !$isLoading}
<div
    class="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex items-center gap-3 rounded-lg bg-foreground px-4 py-3 text-sm text-background shadow-popover pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3"
    style="transition: opacity 300ms; opacity: {showBanner ? 1 : 0}; pointer-events: {showBanner ? 'auto' : 'none'};"
    aria-hidden={!showBanner}
>
    <span>{bannerMessage}</span>
    {#if needRefreshValue}
        <button
            onclick={() => updateServiceWorker?.(true)}
            class="rounded bg-background px-2 py-0.5 text-xs font-medium text-foreground hover:bg-surface"
        >
            {$t('pwa.reload')}
        </button>
    {/if}
    <button onclick={() => { showBanner = false; }} aria-label={$t('pwa.close')} class="opacity-60 hover:opacity-100">✕</button>
</div>
{/if}
