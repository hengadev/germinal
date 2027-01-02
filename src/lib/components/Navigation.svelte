<script lang="ts">
    import { page } from "$app/state";
    import { onMount, onDestroy } from "svelte";
    import { browser } from "$app/env";
    import { t } from 'svelte-i18n';
    import { Menu, X } from "@lucide/svelte";
    import LanguageSwitcher from './LanguageSwitcher.svelte';
    import Logo from './Logo.svelte';
    import SideDrawer from './SideDrawer.svelte';

    type Props = {
        hasSpotlightEvent?: boolean;
        hasUpcomingEvents?: boolean;
        hasPublishedTalents?: boolean;
    };

    let { hasSpotlightEvent = true, hasUpcomingEvents = false, hasPublishedTalents = false }: Props = $props();

    let scrolled = $state(false);
    let isMobileMenuOpen = $state(false);

    // Only the home page opens on a full-screen photograph; so does an
    // announcement page whose hero fills the first screen (a video, or a
    // cover that does not already show the Event's name) — the Event
    // pages keep a key visual or no hero at all under a solid bar.
    const heroEvent = $derived(
        page.data.event as
            | {
                    coverVideo?: { type?: string; url?: string } | null;
                    coverMedia?: { type?: string; url?: string } | null;
                    coverShowsTitle?: boolean;
              }
            | null
            | undefined
    );
    const fullBleedHero = $derived.by(() => {
        const e = heroEvent;
        if (!e || page.data.project || !/^\/events\/[^/]+\/?$/.test(page.url.pathname)) return false;
        if (e.coverVideo?.type === 'video' && e.coverVideo.url) return true;
        return e.coverMedia?.type === 'image' && !!e.coverMedia.url && e.coverShowsTitle !== true;
    });
    const isHeroPage = $derived(page.url.pathname === '/' || fullBleedHero || page.data.heroPage === true);
    const showScrolledState = $derived(!isHeroPage || scrolled);
    // A page on black (its data says darkPage: true) keeps a black bar with white text at every scroll.
    const dark = $derived(page.data.darkPage === true);
    // Ink text only on the white bar; on a dark page the text stays white.
    const inkText = $derived(showScrolledState && !dark);

    function handleScroll() {
        if (!isHeroPage) {
            scrolled = false;
            return;
        }
        // A page whose hero is a photograph (a Talent's page) turns white once that hero has scrolled away.
        if (page.data.heroPage === true) {
            const hero = document.querySelector<HTMLElement>('[data-hero]');
            scrolled = window.scrollY > (hero?.offsetHeight ?? window.innerHeight) - 72;
            return;
        }
        scrolled = window.scrollY > window.innerHeight;
    }

    const navItems = $derived([
        ...(hasSpotlightEvent ? [{ href: "/spotlight", label: $t('nav.upcomingEvent') }] : []),
        ...(hasUpcomingEvents ? [{ href: "/a-venir", label: $t('nav.upcoming') }] : []),
        { href: "/manifesto", label: $t('nav.manifesto') },
        { href: "/events", label: $t('nav.events') },
        ...(hasPublishedTalents ? [{ href: "/talents", label: $t('nav.talents') }] : []),
        { href: "/contact", label: $t('nav.contact') },
    ]);

    function isActive(href: string): boolean {
        if (href === "/") {
            return page.url.pathname === "/";
        }
        // An Event's page sits under /events/<id>: a Portfolio project
        // belongs to « Projets », an upcoming Public Event to « À venir ».
        if (page.url.pathname.startsWith("/events/")) {
            if (href === "/events") return !!page.data.project;
            if (href === "/a-venir") return page.data.event?.visibility === "public";
        }
        return page.url.pathname.startsWith(href);
    }

    function handleResize() {
        if (window.innerWidth >= 1280 && isMobileMenuOpen) {
            isMobileMenuOpen = false;
        }
    }

    onMount(() => {
        if (!browser) return;
        window.addEventListener("scroll", handleScroll, { passive: true });
        handleScroll(); // Initial check
    });

    onDestroy(() => {
        if (!browser) return;
        window.removeEventListener("scroll", handleScroll);
    });

    $effect(() => {
        if (!browser) return;
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    });
</script>

<svelte:window
    onkeydown={(e) => {
        if (e.key === "Escape") isMobileMenuOpen = false;
    }}
/>


<div
    class="print:hidden fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-4 py-4 xl:grid xl:grid-cols-[1fr_auto_1fr] xl:py-4 xl:px-12 border transition-colors duration-300 {dark
        ? `bg-foreground border-transparent`
        : showScrolledState
          ? `bg-white border-border-card`
          : `bg-transparent border-transparent`}"
>
    <button
        onclick={() => (isMobileMenuOpen = true)}
        aria-label="Open navigation menu"
        aria-expanded={isMobileMenuOpen}
        class="flex items-center justify-center xl:hidden w-11 h-11"
    >
        <Menu
            size={24}
            class={inkText ? "text-foreground" : "text-white"}
        />
    </button>

    <a
        href="/"
        class="flex items-center transition-colors duration-300 {inkText
            ? `text-foreground`
            : `text-white`} xl:justify-self-start"
    >
        <Logo class="block h-6 w-auto" />
    </a>

    <nav class="hidden xl:block">
        <ul class="flex gap-12">
            {#each navItems as item}
                <li>
                    <a
                        href={item.href}
                        class="font-medium transition-colors {inkText
                            ? `text-muted-foreground hover:text-foreground`
                            : `text-white/80 hover:text-white`} {isActive(
                            item.href,
                        )
                            ? inkText
                                ? `text-foreground`
                                : `text-white`
                            : ``} {isActive(item.href) ? `font-bold` : ``}"
                    >
                        {item.label}
                    </a>
                </li>
            {/each}
        </ul>
    </nav>

    <div class="flex justify-end gap-4 items-center hidden xl:flex">
        <LanguageSwitcher scrolled={inkText} />
            <!-- NOTE: that will be implemented later when we have the payment part set -->
            <!-- <div class="flex justify-end"> -->
            <!--     <a -->
            <!--         href="/upcoming" -->
            <!--         class="text-sm px-4 py-2 border rounded-md transition-colors {showScrolledState -->
            <!--             ? `border-border-input-hover text-muted-foreground hover:text-foreground hover:border-border-input-hover` -->
            <!--             : `border-white/30 text-white/80 hover:text-white hover:border-white`}" -->
            <!--     > -->
            <!--         Reserve ta place -->
            <!--     </a> -->
            <!-- </div> -->
    </div>
</div>

<SideDrawer bind:isOpen={isMobileMenuOpen}>
    <div class="flex flex-col h-full">
        <div class="flex justify-end mb-6">
            <button
                onclick={() => (isMobileMenuOpen = false)}
                aria-label="Close navigation menu"
                class="w-11 h-11 flex items-center justify-center"
            >
                <X size={24} />
            </button>
        </div>

        <nav class="flex-1">
            <ul class="flex flex-col gap-1 list-none p-0 m-0">
                {#each navItems as item}
                    <li>
                        <a
                            href={item.href}
                            onclick={() => (isMobileMenuOpen = false)}
                            class="block py-3 px-6 rounded-lg min-h-[44px] transition-colors {isActive(
                                item.href,
                            )
                                ? 'bg-surface-hover text-foreground font-semibold'
                                : 'text-muted-foreground hover:bg-surface hover:text-foreground'}"
                        >
                            {item.label}
                        </a>
                    </li>
                {/each}
            </ul>
        </nav>

        <div class="h-px bg-muted my-6"></div>

        <div class="flex flex-col gap-3">
            <LanguageSwitcher scrolled={true} />
        </div>
    </div>
</SideDrawer>
