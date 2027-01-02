<script lang="ts">
    import Navigation from "#lib/components/Navigation.svelte";
    import CookieConsentBanner from "#lib/components/CookieConsentBanner.svelte";
    import type { LayoutData } from "./$types";
    import Logo from "#lib/components/Logo.svelte";
    import { t } from 'svelte-i18n';
    import { onMount } from 'svelte';
    import { browser } from '$app/env';
    import { refreshAll, onNavigate } from '$app/navigation';
    import { page } from '$app/state';

    let { data, children }: { data: LayoutData; children: any } = $props();

    // SvelteKit's post-navigation hash scroll double-counts scroll-margin-top
    // (it restores y = pageYOffset + rect.top, which assumes rect.top === 0), so
    // deep links land flush under the fixed nav. Scroll ourselves, after kit's
    // sequence settles, with native scrollIntoView — it honours scroll-margin-top.
    function scrollToHashTarget(hash: string) {
        requestAnimationFrame(() => {
            setTimeout(() => {
                document
                    .getElementById(decodeURIComponent(hash.slice(1)))
                    ?.scrollIntoView({ block: 'start' });
            }, 0);
        });
    }

    onNavigate((navigation) => {
        const hash = navigation.to?.url.hash;
        if (hash) scrollToHashTarget(hash);
    });

    // Direct loads with a fragment never scroll after hydration either.
    onMount(() => {
        if (browser && location.hash) scrollToHashTarget(location.hash);
    });

    // Handle bfcache (back-forward cache) to ensure fresh data when returning from admin subdomain
    onMount(() => {
        if (!browser) return;

        const handlePageShow = (event: PageTransitionEvent) => {
            // If page is being restored from bfcache, invalidate all data to ensure fresh state
            if (event.persisted) {
                refreshAll();
            }
        };

        window.addEventListener('pageshow', handlePageShow);

        return () => {
            window.removeEventListener('pageshow', handlePageShow);
        };
    });
</script>

<!-- While the site is closed, only « Retrouver mon billet » is drawn here: its links ask the
     server, which answers with the page of the visitors. The router alone would open the pages
     that hold no data. -->
<div class="min-h-screen flex flex-col" data-sveltekit-reload={data.siteClosed ? '' : 'off'}>
    <Navigation hasSpotlightEvent={data.hasSpotlightEvent} hasUpcomingEvents={data.hasUpcomingEvents} hasPublishedTalents={data.hasPublishedTalents} />

    <main class="flex-1">
        {@render children()}
    </main>

    <!-- A page that ends on a dark band (a project, a page on black) meets
         the footer without a white gap; a page on black gets a hairline. -->
    <footer
        class="bg-foreground text-white pt-[72px] pb-8 {page.data.darkPage
            ? 'border-t border-white/20'
            : page.data.project || page.data.flushFooter
              ? ''
              : 'mt-12'}"
    >
        <div class="mx-auto max-w-[1280px] px-5 lg:px-12">
            <div class="grid grid-cols-1 lg:grid-cols-[2fr_1fr_1fr] gap-9 lg:gap-16">
                <div class="flex flex-col items-start gap-3">
                    <Logo class="block h-8 w-auto" />
                    <p class="mt-2 max-w-[22em] text-[18px] leading-relaxed text-white/[0.66]">
                        {$t('footer.tagline')}
                    </p>
                    <a
                        href="mailto:contact@germinalstudio.co"
                        class="mt-2 text-[18px] underline underline-offset-4 hover:opacity-70 transition-opacity"
                    >
                        contact@germinalstudio.co
                    </a>
                    <a
                        class="text-[18px] underline underline-offset-4 hover:opacity-70 transition-opacity"
                        target="_blank"
                        href="https://www.instagram.com/Germinal.studio/"
                        rel="noopener noreferrer"
                    >
                        {$t('footer.instagramLabel')}
                    </a>
                </div>

                <div class="flex flex-col gap-3">
                    <p class="text-[12px] font-medium uppercase tracking-[0.15em] text-white/[0.66]">
                        {$t('footer.explore')}
                    </p>
                    <nav class="flex flex-col gap-3">
                        <a href="/manifesto" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('nav.manifesto')}
                        </a>
                        {#if data.hasUpcomingEvents}
                            <a href="/a-venir" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                                {$t('nav.upcoming')}
                            </a>
                        {/if}
                        <a href="/events" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('nav.events')}
                        </a>
                        {#if data.hasPublishedTalents}
                            <a href="/talents" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                                {$t('nav.talents')}
                            </a>
                        {/if}
                        <a href="/contact" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('nav.contact')}
                        </a>
                        <!-- Tickets are sold only for upcoming Events: « Retrouver mon
                             billet » follows « À venir ». -->
                        {#if data.hasUpcomingEvents}
                            <a href="/find-ticket" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                                {$t('nav.findTicket')}
                            </a>
                        {/if}
                        {#if data.giftCardsOnSale}
                            <a href="/carte-cadeau" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                                {$t('nav.giftCard')}
                            </a>
                        {/if}
                    </nav>
                </div>

                <div class="flex flex-col gap-3">
                    <p class="text-[12px] font-medium uppercase tracking-[0.15em] text-white/[0.66]">
                        {$t('footer.legal')}
                    </p>
                    <nav class="flex flex-col gap-3">
                        <a href="/legal/privacy" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('footer.privacyPolicy')}
                        </a>
                        <a href="/legal/terms" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('footer.termsOfSale')}
                        </a>
                        <a href="/legal/mentions" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('footer.mentionsLegales')}
                        </a>
                        <a href="/faq" class="text-[18px] hover:opacity-70 transition-opacity w-fit">
                            {$t('footer.faq')}
                        </a>
                    </nav>
                </div>
            </div>

            <div class="mt-14 border-t border-white/20 pt-5 text-[14px] text-white/[0.66]">
                <p>&copy; {new Date().getFullYear()} Germinal. {$t('footer.allRightsReserved')}</p>
            </div>
        </div>
    </footer>
</div>

{#if browser}
    <CookieConsentBanner />
{/if}
