<script lang="ts">
    import { afterNavigate, beforeNavigate, snapshot } from "$app/navigation";
    import { page } from "$app/state";
    import { browser } from "$app/env";
    import { onMount, untrack } from "svelte";
    import Toaster from "#lib/components/toast/Toaster.svelte";
    import NavigationBar from "#lib/components/ui/NavigationBar.svelte";
    import AppName from "#lib/components/AppName.svelte";
    import SkipLink from "#lib/components/ui/SkipLink.svelte";
    import { keepHeight } from "#lib/actions/keep-height.ts";
    import { releaseNumberField } from "#lib/utils/number-wheel.ts";
    import { setToastContext } from "#lib/components/toast/state.svelte.ts";
    import { adminDarkMode } from "#lib/stores/adminDarkMode.svelte.ts";
    import { CalendarDays, KeyRound, LayoutDashboard, ListChecks, LogOut, ScanLine } from "@lucide/svelte";
    import BottomBar from "#lib/components/staff/nav/BottomBar.svelte";
    import HeaderActions from "#lib/components/staff/nav/HeaderActions.svelte";
    import EventPicker from "#lib/components/staff/nav/EventPicker.svelte";
    import ScanOverlay from "#lib/components/staff/scanner/ScanOverlay.svelte";
    import InstallCard from "#lib/components/install/InstallCard.svelte";
    import IOSInstallSheet from "#lib/components/install/IOSInstallSheet.svelte";
    import { markAppOpened } from "#lib/components/launch/session.ts";
    import { openScanOverlay } from "#lib/components/staff/scanner/scan-overlay.svelte.ts";
    import { queueState, signedInAs } from "#lib/staff/offline/arrival-queue.svelte.ts";
    import { onlineState } from "#lib/staff/offline/online-state.svelte.ts";
    import { pageAsked } from "#lib/staff/offline/page-asked.svelte.ts";
    import { getReadyFirst, leaveApp, serverAnswers } from "#lib/staff/offline/pages.ts";
    import { keepSending } from "#lib/staff/offline/send-arrivals.ts";
    import { signOut } from "#lib/staff/offline/sign-out.svelte.ts";
    import { eraseCopyInTime, openCopyFor } from "#lib/staff/offline/snapshot-store.ts";
    import { ticketReader } from "#lib/staff/ticket-reader.ts";
    import { keepUpToDate } from "#lib/staff/keep-up-to-date.ts";
    import OfflineState from "#lib/components/staff/offline/OfflineState.svelte";
    import ArrivalConflictsSheet from "#lib/components/staff/offline/ArrivalConflictsSheet.svelte";
    import SignOutSheet from "#lib/components/staff/offline/SignOutSheet.svelte";
    import { arrivalSaid } from "#lib/components/staff/arrivees/arrival-said.svelte.ts";
    import type { LayoutData } from "./$types";

    let {
        data,
        children,
    }: { data: LayoutData; children: import("svelte").Snippet } = $props();

    // Above the bottom bar of a phone, and above its scan button when there is one
    const aboveBottomBar = $derived(
        data.scanTargets.length > 0
            ? 'calc(8.5rem + env(safe-area-inset-bottom))'
            : 'calc(5rem + env(safe-area-inset-bottom))',
    );

    // « Espace Admin » leads to the Event that is open, at its page of the Admin app.
    const adminHref = $derived(
        data.adminUrl &&
            data.adminUrl +
                (page.route.id?.startsWith("/(staff)/staff/events/[id]") ? `/events/${page.params.id}` : ""),
    );

    // The page that is open, marked in the menu on the left. That of an Event is in « Événements ».
    const onEvents = $derived(
        page.url.pathname === "/staff" || page.url.pathname.startsWith("/staff/events"),
    );
    const onTasks = $derived(page.url.pathname === "/staff/taches");
    const onAccount = $derived(page.url.pathname === "/staff/change-password");
    const menuLink = (open: boolean) =>
        `flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
            open
                ? "bg-foreground text-background hover:bg-foreground/85"
                : "text-foreground-alt hover:bg-surface-hover hover:text-foreground"
        }`;

    // The page, which scrolls in it on a phone: another page opens at its top. An address that
    // the page writes for itself, a tab or a search, is not one.
    let mainEl: HTMLElement;
    afterNavigate(({ from, to }) => {
        if (from && from.url.pathname !== to?.url.pathname) mainEl.scrollTop = 0;
    });

    // A Back or a reload finds the place again, once the page is drawn. The page of an Event
    // keeps its own, one for each tab (event-view).
    snapshot({
        id: "staff-main-place",
        capture: () => (page.url.pathname.startsWith("/staff/events/") ? null : mainEl.scrollTop),
        restore: (top: number | null) => {
            if (top !== null) mainEl.scrollTop = top;
        },
    });

    // Set up toast context for all staff pages
    const toast = setToastContext();

    // Without a network, the page on screen stays, with the guest list.
    beforeNavigate((navigation) => getReadyFirst(navigation, toast));

    // The phone's copy of the Day, each time the server has answered: before the page is
    // drawn, because the page reads the copy.
    $effect.pre(() => {
        const { user, doorDays } = data;
        untrack(() => openCopyFor(user.id, doorDays));
    });
    $effect(eraseCopyInTime);

    // The arrivals kept on the phone belong to whoever recorded them.
    const userId = $derived(data.user.id);
    const firstName = $derived(data.user.firstName);
    $effect(() => {
        const account = { id: userId, firstName };
        untrack(() => signedInAs(account));
    });

    // The phone does not always know that the network is back: the server is asked until it
    // answers. What waits is then sent, of every event and from any page, and the page read
    // again, for what has changed meanwhile. Someone else signed in has arrivals of their own.
    let missed = false;
    $effect(() => {
        if (!onlineState.online) {
            missed = true;
            const timer = setInterval(serverAnswers, 10_000);
            return () => clearInterval(timer);
        }
        userId;
        return untrack(() => keepSending(missed));
    });

    // During a Day, every tab of an event follows what colleagues do.
    const dayUnderWay = $derived(Boolean(page.data.access?.day));
    $effect(() => {
        if (dayUnderWay) return keepUpToDate();
    });

    // Some phones read the tickets with a file to download. Whoever may scan today gets it now,
    // or as soon as the network is back: the scanner then works without one.
    $effect(() => {
        if (data.scanTargets.length > 0 && onlineState.online) ticketReader().catch(() => {});
    });

    // The launch screen plays once per opening of the app (root layout).
    onMount(markAppOpened);

    // Apply dark mode class to html element only when in staff routes
    $effect(() => {
        if (browser) {
            if (adminDarkMode.get()) {
                document.documentElement.classList.add('dark');
            } else {
                document.documentElement.classList.remove('dark');
            }
        }
    });

    // Clean up: remove dark class when leaving staff routes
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
    <NavigationBar asked={pageAsked.waiting} />

    <!-- La page est dessinée une seule fois ; ce qui l'entoure change à `lg`. En dessous, elle
         défile dans <main>, entre l'en-tête et la barre. Au-dessus, c'est la fenêtre qui défile :
         rien autour de la page ne doit avoir d'overflow, sinon ce qui est `sticky` ne colle plus
         à la fenêtre. <main> est `relative` pour garder ce qui est hors du flux, comme un texte
         pour lecteur d'écran : sinon le document dépasse le téléphone, et tout l'écran peut glisser. -->
    <div class="flex flex-col h-screen h-[100dvh] overflow-hidden bg-muted/25 lg:flex-row lg:h-auto lg:min-h-screen lg:overflow-visible">
        <!-- À côté de la page sur un ordinateur : elle reste à l'écran, quelle que soit la longueur de la liste -->
        <aside
            class="hidden lg:flex flex-col sticky top-0 h-screen h-[100dvh] w-64 bg-background border-r border-border-card"
            aria-label="Menu principal"
        >
            <div class="pt-4.5 pb-1 pr-4 pl-5 border-b border-border-card">
                <!-- A logo a little smaller than on a phone: it has to leave room for the two buttons. -->
                <div class="flex items-center justify-between gap-1">
                    <AppName app="staff" logo="h-[18px] w-[5.75rem]" />
                    <HeaderActions targets={data.headerActions} />
                </div>
                <!-- The place of the state of the network, kept while there is none to say. -->
                <OfflineState onverify={() => (queueState.verifying = true)}>
                    <div class="h-5"></div>
                </OfflineState>
            </div>

            <!-- Sur une fenêtre basse, les entrées défilent entre l'en-tête et la déconnexion. -->
            <nav class="min-h-0 flex-1 overflow-y-auto p-4 space-y-1" aria-label="Menu principal">
                <a href="/staff?liste" class={menuLink(onEvents)} aria-current={onEvents ? "page" : undefined}>
                    <CalendarDays size={20} />
                    <span class="font-medium">Événements</span>
                </a>

                {#if data.scanTargets.length > 0}
                    <button
                        type="button"
                        onclick={() => openScanOverlay(data.scanTargets)}
                        class="w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-foreground-alt hover:bg-surface-hover hover:text-foreground"
                    >
                        <ScanLine size={20} />
                        <span class="font-medium">Scanner</span>
                    </button>
                {/if}

                <a href="/staff/taches" class={menuLink(onTasks)} aria-current={onTasks ? "page" : undefined}>
                    <ListChecks size={20} />
                    <span class="font-medium">Tâches</span>
                </a>

                <a href="/staff/change-password" class={menuLink(onAccount)} aria-current={onAccount ? "page" : undefined}>
                    <KeyRound size={20} />
                    <span class="font-medium">Compte</span>
                </a>

                {#if adminHref}
                    <a
                        href={adminHref}
                        data-sveltekit-reload
                        onclick={(event) => leaveApp(event, toast)}
                        class={menuLink(false)}
                    >
                        <LayoutDashboard size={20} />
                        <span class="font-medium">Espace Admin</span>
                    </a>
                {/if}
            </nav>

            <!-- Utilisateur -->
            <div class="p-4 border-t border-border-card">
                <div class="flex items-center gap-3 mb-4">
                    <div
                        class="w-10 h-10 rounded-full flex items-center justify-center bg-muted border border-border-card"
                    >
                        <span class="text-sm font-semibold text-foreground-alt uppercase">
                            {data.user.email[0].toUpperCase()}
                        </span>
                    </div>
                    <div class="flex-1 min-w-0">
                        <p class="text-sm font-medium text-foreground truncate">
                            {data.user.email}
                        </p>
                        <p class="text-xs text-muted-foreground">
                            {data.user.role === 'admin' ? 'Administration' : 'Staff'}
                        </p>
                    </div>
                </div>

                <form
                    method="POST"
                    action="/logout"
                    onsubmit={(event) => {
                        event.preventDefault();
                        const form = event.currentTarget;
                        signOut(toast, () => form.submit());
                    }}
                >
                    <button
                        type="submit"
                        class="w-full flex items-center gap-3 px-4 py-3 text-sm text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg transition-colors"
                    >
                        <LogOut size={18} />
                        <span>Se déconnecter</span>
                    </button>
                </form>
            </div>
        </aside>

        <!-- Au-dessus de la page sur un téléphone ou une tablette. Les boutons de l'en-tête et
             l'état du réseau sont aussi dans la barre latérale : l'une des deux est masquée. -->
        <header class="lg:hidden flex-shrink-0 bg-background border-b border-border-card z-40">
            <div class="flex items-center justify-between gap-3 px-4 py-1.5">
                <div class="min-w-0">
                    <AppName app="staff" class="h-6 pt-0.5" />
                    <OfflineState onverify={() => (queueState.verifying = true)} />
                </div>
                <HeaderActions targets={data.headerActions} {adminHref} signsOut />
            </div>
        </header>

        <main
            id="contenu"
            bind:this={mainEl}
            {@attach keepHeight}
            class="focus-override outline-none relative flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden lg:overflow-visible lg:bg-background"
        >
            {@render children()}
        </main>

        <!-- En dessous : les onglets, avec le bouton Scanner flottant -->
        <BottomBar scanTargets={data.scanTargets} />
    </div>

    <Toaster bottomOffset={aboveBottomBar} errorsAtTop />
</div>

<!-- L'arrivée qu'on vient d'enregistrer, lue à voix haute, depuis un seul endroit. -->
<p class="sr-only" role="status">{arrivalSaid.text}</p>

<!-- Le scanner en plein écran (issue 034), au-dessus de tout. -->
<ScanOverlay targets={data.scanTargets} />

<!-- « Pour quel événement ? », des raccourcis de l'en-tête. -->
<EventPicker />

<!-- Les arrivées à vérifier, ouvertes depuis l'état du réseau. -->
<ArrivalConflictsSheet open={queueState.verifying} onClose={() => (queueState.verifying = false)} />

<!-- La question avant de se déconnecter avec des arrivées non envoyées. -->
<SignOutSheet />

<!-- L'offre d'installation (issue 075) : carte flottante au-dessus de la
     barre mobile (et de son bouton Scanner) ou en bas à droite sur bureau. -->
{#if data.user}
    <InstallCard app="staff" bottomOffset={aboveBottomBar} />
{/if}

<!-- La feuille iOS de l'offre d'installation (issue 062). -->
{#if data.user}
    <IOSInstallSheet app="staff" />
{/if}
