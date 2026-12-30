<script lang="ts">
    import { page } from "$app/state";
    import { slide } from "svelte/transition";
    import { browser } from "$app/env";
    import { onMount, setContext, tick } from "svelte";
    import { afterNavigate, snapshot } from "$app/navigation";
    import AdminSidebar from "./AdminSidebar.svelte";
    import NavBadge from "./NavBadge.svelte";
    import Toaster from "#lib/components/toast/Toaster.svelte";
    import { setToastContext } from "#lib/components/toast/state.svelte.ts";
    import Drawer from "#lib/components/ui/Drawer.svelte";
    import NavigationBar from "#lib/components/ui/NavigationBar.svelte";
    import SkipLink from "#lib/components/ui/SkipLink.svelte";
    import { adminDarkMode } from "#lib/stores/adminDarkMode.svelte.ts";
    import ThemeToggle from "#lib/components/admin/ThemeToggle.svelte";
    import AppName from "#lib/components/AppName.svelte";
    import type { LayoutData } from "./$types";
    import { Download, ExternalLink, KeyRound, LogOut, X } from "@lucide/svelte";
    import { ADMIN_MOBILE_BAR, ADMIN_NAV_GROUPS, isAdminNavActive, type AdminNavItem } from "./admin-nav";
    import IOSInstallSheet from "#lib/components/install/IOSInstallSheet.svelte";
    import { canOfferInstall, initInstall, openInstall } from "#lib/components/install/install-prompt.svelte.ts";
    import { keepHeight } from "#lib/actions/keep-height.ts";
    import { releaseNumberField } from '#lib/utils/number-wheel.ts';
    import { markAppOpened } from "#lib/components/launch/session.ts";
    import SiteClosed from "#lib/components/admin/SiteClosed.svelte";
    import { untrack } from "svelte";

    let {
        data,
        children,
    }: { data: LayoutData; children: import("svelte").Snippet } = $props();

    // Set up toast context for all admin pages
    setToastContext();

    // Tell Drawer components in this layout tree not to apply body position:fixed.
    // Admin uses a scroll-jail (<main> scrolls, not body), so body locking corrupts
    // iOS Safari's touch hit-test regions for elements inside the scroll container.
    setContext('drawer-lock-body-scroll', false);

    // The launch screen plays once per opening of the app (root layout).
    onMount(markAppOpened);

    // Started here: ☰ offers the installation on every page.
    onMount(initInstall);

    // Said from the next page on, and until the next one: a line that came or left when the
    // data of the open page is read again (the switch of Paramètres) would move what is there.
    const path = $derived(page.url.pathname);
    const siteClosed = $derived.by(() => {
        path;
        return untrack(() => data.siteClosed);
    });

    // Mobile menu drawer state
    let mobileMenuOpen = $state(false);

    // The bottom bar's pages, and the ☰ menu's groups without them.
    const allNavItems = ADMIN_NAV_GROUPS.flatMap((group) => group.items);
    const mobileBar = ADMIN_MOBILE_BAR.map((href) => allNavItems.find((item) => item.href === href)!);
    const menuGroups = ADMIN_NAV_GROUPS
        .map((group) => ({ ...group, items: group.items.filter((item) => !ADMIN_MOBILE_BAR.includes(item.href)) }))
        .filter((group) => group.items.length > 0);
    const badgeOf = (item: AdminNavItem): number | null => (item.badge ? data[item.badge] : 0);

    // What only ☰ leads to: ☰ says how much waits there, and is lit while one of its pages is
    // open. A count that could not be read leaves the sum unknown, not smaller.
    const menuItems = menuGroups.flatMap((group) => group.items);
    const menuCount = $derived(
        menuItems.reduce<number | null>((sum, item) => {
            const count = badgeOf(item);
            return sum === null || count === null ? null : sum + count;
        }, 0),
    );
    const menuName = $derived(
        menuCount === null ? "Menu, nombre à traiter inconnu" : menuCount > 0 ? `Menu, ${menuCount} à traiter` : "Menu",
    );
    const inMenu = $derived(menuItems.some((item) => isAdminNavActive(item.href, page.url.pathname)));

    let menuButton: HTMLButtonElement;

    // The drawer is closed first, and the keyboard is on ☰: the sheet gives it back there.
    async function install() {
        mobileMenuOpen = false;
        await tick();
        menuButton.focus({ preventScroll: true });
        openInstall();
    }

    // Above the bottom bar of a phone
    const aboveBottomBar = "calc(5.25rem + env(safe-area-inset-bottom))";

    // The page, which scrolls in it on a phone
    let mainEl: HTMLElement;

    // After each client-side navigation, scroll main to top and force iOS Safari
    // to repaint the scroll-jail container. Without this, iOS can freeze the
    // compositing layer and show stale content until a hard refresh.
    // Shallow routing (a search box or a tab writing the address) runs
    // this too since SvelteKit 3: it is not a page change, so no scroll.
    // A Back says `shallow` too when it goes to such an address.
    afterNavigate(({ type, shallow, from, to }) => {
        if (shallow && type !== "popstate") return;
        // An address that names a place of the page has been brought to it already. The tabs of
        // the event editor are in the address too, and name no place.
        const place = to?.url.hash.slice(1);
        if (type !== "popstate" && place && document.getElementById(place)) return;
        if (browser && mainEl) {
            // A Back is given its place (below), and a filter keeps it.
            const filtered = type === "goto" && from?.url.pathname === to?.url.pathname;
            if (type !== "popstate" && !filtered) mainEl.scrollTop = 0;
            void mainEl.getBoundingClientRect();
        }
    });

    // How far down <main> was, given back by a Back or a reload once the page is drawn. The
    // browser does it for the window, which scrolls on a computer, not for this.
    snapshot({
        id: "admin-main-place",
        capture: () => mainEl.scrollTop,
        restore: (top: number) => {
            mainEl.scrollTop = top;
            void mainEl.getBoundingClientRect();
        },
    });

    // Apply dark mode class to html element only when in admin routes
    $effect(() => {
        if (browser) {
            if (adminDarkMode.get()) {
                document.documentElement.classList.add('dark');
            } else {
                document.documentElement.classList.remove('dark');
            }
        }
    });

    /** The page of one Event has a line of its own at the top of a phone: « ← », its name, « Publier ». */
    const inEvent = $derived(/^\/admin\/events\/[^/]+$/.test(page.url.pathname) && !page.error);

    // Clean up: remove dark class when leaving admin routes
    $effect(() => {
        return () => {
            if (browser) {
                document.documentElement.classList.remove('dark');
            }
        };
    });
</script>

<svelte:window onwheel={releaseNumberField} />

<div class="back-office contents">
<SkipLink />
<NavigationBar />

<!-- The page is drawn once; what surrounds it changes at `lg`. Below, it scrolls in <main>, between
     the header and the bar. Above, the window scrolls: nothing around the page may have an
     overflow there, or what is `sticky` would no longer stick to the window. <main> is `relative`
     to hold what is out of the flow, such as a text for a screen reader: else the document gets
     taller than the phone, and the whole screen can be pushed up. -->
<div class="flex flex-col h-screen h-[100dvh] overflow-hidden bg-muted/25 lg:bg-background lg:flex-row lg:h-auto lg:min-h-screen lg:overflow-visible">
    <!-- Beside the page on a computer -->
    <AdminSidebar {data} {siteClosed} />

    <!-- Above the page on a phone or a tablet. The menu is in the sidebar too; the theme, in the menu of its account. In an
         Event, its name takes the place: a phone has no height for both. -->
    <header class="{inEvent ? 'hidden' : 'lg:hidden'} flex-shrink-0 bg-background border-b border-border-card z-40">
        <div class="flex items-center justify-between px-4 py-3">
            <AppName app="admin" />
            <div class="flex items-center gap-2">
                <ThemeToggle />
                <button
                    type="button"
                    bind:this={menuButton}
                    onclick={() => (mobileMenuOpen = true)}
                    class="relative p-3 rounded-lg transition-colors {inMenu
                        ? 'bg-foreground text-background'
                        : 'text-foreground-alt hover:text-foreground hover:bg-muted'}"
                    aria-label={menuName}
                    aria-current={inMenu ? "true" : undefined}
                >
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    >
                        <line x1="3" x2="21" y1="6" y2="6"></line>
                        <line x1="3" x2="21" y1="12" y2="12"></line>
                        <line x1="3" x2="21" y1="18" y2="18"></line>
                    </svg>
                    <!-- In the corner, above the three lines. The name of the button says it. -->
                    <span aria-hidden="true">
                        <NavBadge count={menuCount} class="absolute top-0 right-0 text-xs px-1 min-w-4 leading-4" />
                    </span>
                </button>
            </div>
        </div>
    </header>

    {#if siteClosed}
        <SiteClosed forced={siteClosed.forced} look="line" />
    {/if}

    <main
        id="contenu"
        bind:this={mainEl}
        {@attach keepHeight}
        class="focus-override outline-none relative flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden lg:overflow-visible lg:bg-background"
    >
        {@render children()}
    </main>

    <!-- Below it -->
    <nav
        class="lg:hidden flex-shrink-0 bg-background border-t border-border-card z-50 pb-[env(safe-area-inset-bottom)]"
        aria-label="Menu principal"
    >
        <div class="flex items-stretch">
            {#each mobileBar as item (item.href)}
                {@const active = isAdminNavActive(item.href, page.url.pathname)}
                {@const badge = badgeOf(item)}
                <a
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    class="relative flex-auto flex flex-col items-center justify-center gap-1 pt-3 pb-6 {active
                        ? 'text-foreground'
                        : 'text-foreground-alt hover:text-foreground'}"
                >
                    <item.icon size={20} strokeWidth={2} />
                    <span class="text-xs font-medium whitespace-nowrap max-[359px]:tracking-tight">{item.shortLabel ?? item.label}</span>
                    <NavBadge count={badge} label="{badge} à voir" class="absolute top-1.5 left-1/2 ml-2 text-xs px-1 min-w-4 leading-4" />
                </a>
            {/each}
        </div>
    </nav>
</div>

<Toaster bottomOffset={aboveBottomBar} />

<!-- Mobile Menu Drawer (outside container for proper z-index) -->
<Drawer bind:isOpen={mobileMenuOpen} label="Menu">
    <div class="flex flex-col gap-4 pt-2">
        <!-- User Info, and the way out: in sight however far down the menu is. -->
        <div class="sticky top-0 z-10 -mx-4 -mt-6 flex items-center gap-3 border-b border-border-card bg-background px-4 pt-6 pb-4">
            <div
                class="w-12 h-12 rounded-full flex items-center justify-center bg-muted border border-border-card"
            >
                <span class="text-sm font-semibold text-foreground-alt uppercase">
                    {data.user.email[0].toUpperCase()}
                </span>
            </div>
            <div class="flex-1 min-w-0">
                <p class="text-sm font-medium text-foreground truncate">
                    {data.user.email}
                </p>
                <p class="text-xs text-muted-foreground capitalize">
                    {data.user.role}
                </p>
            </div>
            <button
                type="button"
                onclick={() => (mobileMenuOpen = false)}
                aria-label="Fermer"
                class="-mr-1 shrink-0 p-3 rounded-md text-foreground hover:bg-muted transition-colors"
            >
                <X class="size-5" aria-hidden="true" />
            </button>
        </div>

        <!-- Menu Items: the rest of the navigation, under the sidebar's headings -->
        {#each menuGroups as group (group.label)}
            <div>
                <p class="px-4 pb-1 text-xs text-muted-foreground">{group.label}</p>
                {#each group.items as item (item.href)}
                    {@const active = isAdminNavActive(item.href, page.url.pathname)}
                    {@const badge = badgeOf(item)}
                    <a
                        href={item.href}
                        onclick={() => (mobileMenuOpen = false)}
                        aria-current={active ? "page" : undefined}
                        class="flex items-center gap-3 px-4 py-3 rounded-lg transition-colors {active
                            ? 'bg-foreground text-background'
                            : 'text-foreground-alt hover:text-foreground hover:bg-muted'}"
                    >
                        <item.icon size={20} strokeWidth={1.5} />
                        <span class="text-sm font-medium">{item.label}</span>
                        <NavBadge count={badge} class="ml-auto text-xs px-2 py-0.5 min-w-5" />
                    </a>
                {/each}
            </div>
        {/each}

        <!-- Account: the same actions as the sidebar's account menu -->
        <div class="border-t border-border-card pt-4">
            <a
                href="https://germinalstudio.co"
                target="_blank"
                rel="noopener noreferrer"
                onclick={() => (mobileMenuOpen = false)}
                class="flex items-center gap-3 px-4 py-3 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
            >
                <ExternalLink size={20} strokeWidth={1.5} />
                <span class="text-sm font-medium">Voir le site</span>
            </a>
            <a
                href={data.staffPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onclick={() => (mobileMenuOpen = false)}
                class="flex items-center gap-3 px-4 py-3 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
            >
                <ExternalLink size={20} strokeWidth={1.5} />
                <span class="text-sm font-medium">Portail Staff</span>
            </a>
            {#if canOfferInstall()}
                <button
                    type="button"
                    onclick={install}
                    class="w-full flex items-center gap-3 px-4 py-3 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                >
                    <Download size={20} strokeWidth={1.5} />
                    <span class="text-sm font-medium">Installer l’app</span>
                </button>
            {/if}
            <a
                href="/admin/change-password"
                onclick={() => (mobileMenuOpen = false)}
                class="flex items-center gap-3 px-4 py-3 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
            >
                <KeyRound size={20} strokeWidth={1.5} />
                <span class="text-sm font-medium">Changer le mot de passe</span>
            </a>
            <form method="POST" action="/logout">
                <button
                    type="submit"
                    class="w-full flex items-center gap-3 px-4 py-3 text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-200 hover:bg-red-50 dark:hover:bg-red-950 rounded-lg transition-colors"
                >
                    <LogOut size={20} strokeWidth={1.5} />
                    <span class="text-sm font-medium">Déconnexion</span>
                </button>
            </form>
        </div>
    </div>
</Drawer>

<!-- How to install on an iPhone, asked for from ☰ or from the first page. -->
<IOSInstallSheet app="admin" />
</div>

<style>
    :global(.safe-area-inset-bottom) {
        padding-bottom: env(safe-area-inset-bottom);
    }
</style>
