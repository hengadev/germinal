<script lang="ts">
    import { beforeNavigate } from "$app/navigation";
    import { page } from "$app/state";
    import { browser } from "$app/env";
    import { onMount, untrack } from "svelte";
    import Toaster from "#lib/components/toast/Toaster.svelte";
    import { releaseNumberField } from "#lib/utils/number-wheel.ts";
    import { setToastContext } from "#lib/components/toast/state.svelte.ts";
    import { adminDarkMode } from "#lib/stores/adminDarkMode.svelte.ts";
    import { CalendarDays, KeyRound, ListChecks, LogOut, ScanLine } from "@lucide/svelte";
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
    import { getReadyFirst, serverAnswers } from "#lib/staff/offline/pages.ts";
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

    // During a Day, every tab of an event follows what colleagues do. Here, because this
    // runs once, although the page is drawn twice.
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
    <!-- Mise en page mobile -->
    <div class="lg:hidden h-screen h-[100dvh] flex flex-col overflow-hidden bg-muted/25">
        <!-- En-tête mobile -->
        <header class="flex-shrink-0 bg-background border-b border-border-card z-40">
            <div class="flex items-center justify-between gap-3 px-4 py-1.5">
                <div class="min-w-0">
                    <h1 class="text-lg leading-6 font-semibold text-foreground">Portail Staff</h1>
                    <OfflineState onverify={() => (queueState.verifying = true)} />
                </div>
                <HeaderActions targets={data.headerActions} signsOut />
            </div>
        </header>

        <!-- Contenu, défilable -->
        <main class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
            {@render children()}
        </main>

        <!-- Barre d'onglets en bas, avec le bouton Scanner flottant -->
        <BottomBar scanTargets={data.scanTargets} />

        <Toaster bottomOffset={aboveBottomBar} />
    </div>

    <!-- Mise en page bureau -->
    <div class="hidden lg:flex min-h-screen bg-muted/25">
        <!-- Barre latérale : elle reste à l'écran, quelle que soit la longueur de la liste -->
        <aside class="sticky top-0 h-screen h-[100dvh] w-64 bg-background border-r border-border-card flex flex-col">
            <div class="py-4.5 pr-4 pl-6 border-b border-border-card">
                <div class="flex items-center justify-between gap-2">
                    <h1 class="text-xl font-bold text-foreground">Portail Staff</h1>
                    <HeaderActions targets={data.headerActions} />
                </div>
                <OfflineState onverify={() => (queueState.verifying = true)}>
                    <p class="text-sm text-muted-foreground">Germinal Events</p>
                </OfflineState>
            </div>

            <!-- Sur une fenêtre basse, les entrées défilent entre l'en-tête et la déconnexion. -->
            <nav class="min-h-0 flex-1 overflow-y-auto p-4 space-y-1">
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

        <!-- Contenu -->
        <main class="flex-1 bg-background min-w-0">
            {@render children()}
        </main>

        <Toaster />
    </div>
</div>

<!-- L'arrivée qu'on vient d'enregistrer, lue à voix haute, depuis un seul endroit. -->
<p class="sr-only" role="status">{arrivalSaid.text}</p>

<!-- Le scanner en plein écran (issue 034), rendu une seule fois, au-dessus
     des deux mises en page mobile et bureau. -->
<ScanOverlay targets={data.scanTargets} />

<!-- « Pour quel événement ? », des raccourcis de l'en-tête, rendu une seule fois. -->
<EventPicker />

<!-- Les arrivées à vérifier, ouvertes depuis l'état du réseau, rendues une seule fois. -->
<ArrivalConflictsSheet open={queueState.verifying} onClose={() => (queueState.verifying = false)} />

<!-- La question avant de se déconnecter avec des arrivées non envoyées, rendue une seule fois. -->
<SignOutSheet />

<!-- L'offre d'installation (issue 075) : carte flottante au-dessus de la
     barre mobile (et de son bouton Scanner) ou en bas à droite sur bureau. -->
{#if data.user}
    <InstallCard app="staff" bottomOffset={aboveBottomBar} />
{/if}

<!-- La feuille iOS de l'offre d'installation (issue 062), rendue une seule fois. -->
{#if data.user}
    <IOSInstallSheet app="staff" />
{/if}
