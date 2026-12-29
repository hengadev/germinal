<script lang="ts">
    import { enhance } from "$app/forms";
    import { goto, refreshAll } from "$app/navigation";
    import {
        Plus,
        Calendar,
        MapPin,
        Eye,
        EyeOff,
        Edit,
        Trash2,
        Tag,
        Lock,
        Copy,
    } from "@lucide/svelte";
    import type { PageData, ActionData } from "./$types";
    import Question from "#lib/components/admin/Question.svelte";
    import DuplicateEventDialog from "#lib/components/admin/DuplicateEventDialog.svelte";
    import NewEventDialog from "#lib/components/admin/NewEventDialog.svelte";
    import Modal from "#lib/components/ui/Modal.svelte";
    import { groupByStanding } from "#lib/utils/event-standing.ts";
    import { cannotDeleteEvent } from "#lib/utils/event-deletion.ts";
    import SearchInput from "#lib/components/admin/SearchInput.svelte";
    import NoResult from "#lib/components/admin/NoResult.svelte";
    import SlidingBox from "#lib/components/admin/SlidingBox.svelte";
    import ListFilters from "#lib/components/admin/ListFilters.svelte";
    import { listAddress } from "#lib/utils/list-address.svelte.ts";
    import { fuzzyFilter } from "#lib/utils/fuzzy-search.ts";
    import { VISIBILITY_LABELS } from "#lib/utils/event-access.ts";
    import { adminEventTitle } from "#lib/utils/event-text.ts";
    import { dayOf } from "#lib/utils/event-time.ts";
    import { dayRange, formatDay, plain, shortDate } from "#lib/utils/french-dates.ts";
    import type { EventCompleteness } from "#lib/utils/event-warnings.ts";
    import { DEFAULT_EVENT_LIST_SORT, EVENT_LIST_SORTS } from "#lib/utils/event-list-sort.ts";

    let {
        data,
        form,
    }: { data: PageData; form: ActionData & { success?: string } } = $props();

    // Event type
    type Event = (typeof data.events)[number];

    // The search and the order are in the address. The search reads title, place and dates,
    // in either language, and is applied here.
    const list = listAddress({ typed: ["q"], inPage: ["q"] });
    const query = $derived(list.typed.q.trim());
    const events = $derived(
        fuzzyFilter(data.events, query, (event) => [
            event.titleFr,
            event.titleEn,
            event.locationFr,
            event.locationEn,
            plain(datesOf(event)),
            // As shown, then in figures: « 30/12/2026 ».
            ...[event.startDate, event.endDate].flatMap((date) =>
                date
                    ? [plain(formatDate(date, event.timeZone)), formatDay(dayOf(date, event.timeZone), { day: "2-digit", month: "2-digit", year: "numeric" })]
                    : []
            ),
        ])
    );

    // « Prochains d’abord » draws the list in groups; the other orders are one list, without a title.
    const groups = $derived(
        data.sort === "next"
            ? groupByStanding(events, data.standings ?? {})
            : [{ key: "all", title: "", events }]
    );

    // The list's filter, kept in the URL so it survives a reload.
    const FILTERS = [
        { value: "all", label: "Tous" },
        { value: "draft", label: "Brouillons" },
        { value: "private", label: "Privés" },
        { value: "public", label: "Publics" },
        { value: "portfolio", label: "Portfolio" },
    ] as const;
    const filtered = $derived(data.filter !== "all" || query !== "");
    const showAll = () => list.clear("filter");

    let question = $state<Question>();

    // « Nouvel événement » asks how the guests pay: the answer creates it.
    let creating = $state(false);

 // « Dupliquer » (issue 046): asks for the copy's Days first.
 let duplicateDialogOpen = $state(false);
 let duplicatedEvent: Event | null = $state(null);
 function openDuplicateDialog(event: Event) {
 duplicatedEvent = event;
 duplicateDialogOpen = true;
 }

 // An Event with Reservations stays: the window says why, and offers no deletion.
 let kept = $state.raw<{ event: Event; reservations: number } | null>(null);
 let keptOpen = $state(false);

 function askDelete(event: Event, from: EventTarget | null) {
 const reservations = data.reservationCounts?.[event.id];
 if (reservations) {
 kept = { event, reservations };
 // Safari does not give a button the keyboard at a click: the window gives it back.
 if (from instanceof HTMLElement) from.focus({ preventScroll: true });
 keptOpen = true;
 return;
 }
 question?.ask(
 {
 title: `Supprimer « ${adminEventTitle(event)} » ?`,
 text: "Ses menus, photos, tâches et codes promo seront supprimés. C’est définitif.",
 confirm: "Supprimer l’événement",
 doing: "Suppression…",
 action: "?/deleteEvent",
 fields: { id: event.id },
 saved: "Événement supprimé",
 // Booked meanwhile: the list is read again, so that it knows at the next click.
 again: (answer) => {
 if (answer.reservations) void refreshAll();
 return undefined;
 },
 },
 from,
 );
 }

 // A click on the row opens the Event, one on what the row holds does its own thing.
 function openRow(click: MouseEvent, id: string) {
 if (!(click.target as Element).closest("a, button")) goto(`/admin/events/${id}`);
 }

 // A Draft may have no Days, hence no dates (issue 036). Its Days are on the Event's clock.
 function formatDate(date: Date | string | null, timeZone: string): string {
 return date ? shortDate(date, timeZone) : "—";
 }

 // The dates of an Event in one piece: « 29–30 déc. 2026 ».
 function datesOf(event: Event): string {
     const { startDate, endDate, timeZone } = event;
     return startDate && endDate ? dayRange(startDate, endDate, timeZone) : formatDate(startDate ?? endDate, timeZone);
 }

 // The filter, the order and the search share the URL: changing one keeps the others.
 function listHref(filter: string, sort: string): string {
 const params = new URLSearchParams();
 if (filter !== "all") params.set("filter", filter);
 if (sort !== DEFAULT_EVENT_LIST_SORT) params.set("sort", sort);
 if (query) params.set("q", query);
 const search = params.toString();
 return search ? `/admin/events?${search}` : "/admin/events";
 }

 // Draft completeness (issue 013, ADR 0010): each Draft row carries
 // « 3/5 » (checked tabs complete), the tabs still missing something on hover.
 function completenessTitle(completeness: EventCompleteness): string {
 const missing = completeness.tabs.filter((tab) => tab.warnings.length > 0);
 return missing.length === 0
 ? "Tous les onglets sont complets"
 : `À compléter : ${missing.map((tab) => tab.title).join(", ")}`;
 }
</script>

<svelte:head>
 <title>Événements | Tableau de bord Admin</title>
</svelte:head>

{#snippet standing(event: Event)}
    {@const stands = data.standings?.[event.id]}
    {#if stands?.when || stands?.places}
        <p class="mt-1 flex flex-wrap gap-x-3 text-sm text-foreground-alt">
            {#if stands.when}<span class="whitespace-nowrap font-medium">{stands.when}</span>{/if}
            {#if stands.places}<span class="whitespace-nowrap">{stands.places}</span>{/if}
        </p>
    {/if}
{/snippet}

{#snippet spotlight(event: Event)}
    {#if event.isSpotlight}
        {@const over = data.standings?.[event.id]?.over}
        <span
            class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-amber-50 text-amber-700"
        >
            <Tag size={12} class="flex-shrink-0" />
            {over ? "À la une, mais terminé" : "À la une"}
        </span>
        {#if over}
            <!-- The public ones: those to come are at the top. -->
            <a
                href="/admin/events?filter=public"
                class="inline-flex min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 items-center text-sm font-medium text-foreground underline"
            >
                Changer
            </a>
        {/if}
    {/if}
{/snippet}

<div class="container mx-auto px-4 py-4 lg:py-12">
 <div
 class="flex flex-wrap items-center justify-between gap-3 mb-4 lg:mb-8"
 >
 <div>
 <h1 class="text-3xl lg:text-4xl font-bold mb-1">Événements</h1>
 <p class="text-muted-foreground text-sm lg:text-base">Gérez vos événements</p>
 </div>
 <button
 type="button"
 onclick={() => (creating = true)}
 class="inline-flex min-h-11 lg:min-h-0 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors cursor-pointer"
 >
 <Plus size={18} />
 <span class="whitespace-nowrap">Nouvel événement</span>
 </button>
 </div>

 <ListFilters
 card={false}
 active={data.filter === "all" ? 0 : 1}
 results={events.length}
 {filtered}
 onreset={showAll}
 >
 {#snippet search()}
 <div class="min-w-0 flex-1 lg:flex-none">
 <SearchInput bind:value={list.typed.q} label="Rechercher un événement" placeholder="Rechercher : titre, lieu, date…" />
 </div>
 {/snippet}
 {#snippet fields()}
 <nav aria-label="Filtrer les événements" class="flex flex-wrap gap-2 lg:flex-1">
 {#each FILTERS as f (f.value)}
 <a
 href={listHref(f.value, data.sort)}
 data-sveltekit-replacestate
 data-sveltekit-noscroll
 data-sveltekit-keepfocus
 aria-current={data.filter === f.value ? "page" : undefined}
 class="inline-flex min-h-11 lg:min-h-0 items-center px-3 py-1.5 text-sm rounded-full border transition-colors {data.filter === f.value
 ? 'bg-foreground text-background border-foreground'
 : 'border-border-card text-foreground-alt hover:bg-muted'}"
 >
 {f.label}
 </a>
 {/each}
 </nav>
 <label class="inline-flex items-center gap-2 text-sm text-foreground-alt">
 Trier par
 <select
 value={data.sort}
 onchange={(e) => list.choose({ sort: e.currentTarget.value === DEFAULT_EVENT_LIST_SORT ? "" : e.currentTarget.value })}
 class="min-h-11 lg:min-h-0 px-3 py-1.5 text-sm border border-border-input rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-foreground cursor-pointer"
 >
 {#each EVENT_LIST_SORTS as option (option.value)}
 <option value={option.value}>{option.label}</option>
 {/each}
 </select>
 </label>
 {/snippet}
 {#snippet summary()}
 <span>{events.length} événement{events.length > 1 ? "s" : ""}</span>
 {/snippet}
 </ListFilters>

 {#if events.length === 0 && filtered}
 <NoResult onreset={showAll} />
 {:else if data.events.length === 0}
 <div
 class="bg-background rounded-lg border border-border-card p-12 text-center"
 >
 <Calendar size={48} class="mx-auto mb-4 text-muted-foreground" />
 <h2 class="text-xl font-semibold text-foreground mb-2">
 Aucun événement pour le moment
 </h2>
 <p class="text-muted-foreground mb-6">
 Créez votre premier événement pour commencer
 </p>
 <button
 type="button"
 onclick={() => (creating = true)}
 class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors cursor-pointer"
 >
 <Plus size={18} />
 <span>Créer un Événement</span>
 </button>
 </div>
 {:else}
 <!-- Table view for desktop -->
 <SlidingBox label="Événements" class="bg-background rounded-lg border border-border-card hidden lg:block">
            <table class="w-full">
 <thead class="bg-muted border-b border-border-card">
 <tr>
 <th
 class="px-3 xl:px-4 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Événement
 </th>
 <th
 class="px-3 xl:px-4 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Dates
 </th>
 <th
 class="px-3 xl:px-4 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Lieu
 </th>
 <th
 class="px-3 xl:px-4 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Visibilité
 </th>
 <th
 class="px-3 xl:px-4 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Actions
 </th>
 </tr>
 </thead>
 {#each groups as group (group.key)}
 <tbody class="divide-y divide-border-card border-t border-border-card">
 {#if group.title}
 <tr>
 <th colspan="5" scope="colgroup" class="px-3 xl:px-4 pt-5 pb-2 text-left">
 <h2 class="text-base font-semibold text-foreground">{group.title}</h2>
 </th>
 </tr>
 {/if}
 {#each group.events as event (event.id)}
 <tr
 class="hover:bg-muted transition-colors cursor-pointer"
 onclick={(click) => openRow(click, event.id)}
 >
 <td class="px-3 xl:px-4 py-4">
 <div class="flex items-start gap-3">
 {#if event.coverMedia?.url}
 <img
 src={event.coverMedia.url}
 alt=""
 class="w-12 h-12 object-cover rounded-lg flex-shrink-0"
 />
 {:else}
 <div class="w-12 h-12 bg-muted rounded-lg flex items-center justify-center flex-shrink-0">
 <Calendar size={20} class="text-muted-foreground" />
 </div>
 {/if}
 <div class="min-w-0">
 <p class="font-medium text-foreground break-words">
 {adminEventTitle(event)}
 </p>
 {@render standing(event)}
 </div>
 </div>
 </td>
 <td class="px-3 xl:px-4 py-4">
 <p class="text-sm font-medium whitespace-nowrap text-foreground">{datesOf(event)}</p>
 </td>
 <td class="px-3 xl:px-4 py-4">
 <div class="flex items-center gap-1 text-sm text-foreground-alt">
 <MapPin size={16} class="flex-shrink-0" />
 <span class="min-w-0 break-words">{event.locationFr ?? event.locationEn ?? "—"}</span>
 </div>
 </td>
 <td class="px-3 xl:px-4 py-4">
 <div class="flex flex-wrap items-center gap-2">
 {#if event.visibility === 'public'}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-green-50 text-green-700"
 >
 <Eye size={12} />
 {VISIBILITY_LABELS.public}
 </span>
 {:else if event.visibility === 'private'}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-sky-50 text-sky-700"
 >
 <Lock size={12} />
 {VISIBILITY_LABELS.private}
 </span>
 {:else}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-muted text-foreground-alt"
 >
 <EyeOff size={12} />
 {VISIBILITY_LABELS.draft}
 </span>
 {/if}
 {@render spotlight(event)}
 {#if event.visibility === 'draft' && data.completeness[event.id]}
 {@const completeness = data.completeness[event.id]}
 <span
 class="inline-flex items-center px-2 py-1 text-xs font-medium rounded-full bg-muted text-foreground-alt"
 title={completenessTitle(completeness)}
 aria-label={completenessTitle(completeness)}
 >
 {completeness.complete}/{completeness.total}
 </span>
 {/if}
 </div>
 </td>
 <td class="px-3 xl:px-4 py-4">
 <div class="flex items-center justify-end gap-2">
 <a
 href="/admin/events/{event.id}"
 class="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 title="Modifier"
 >
 <Edit size={18} />
 </a>
 <button
 type="button"
 onclick={() => openDuplicateDialog(event)}
 class="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 title="Dupliquer"
 aria-label="Dupliquer"
 >
 <Copy size={18} />
 </button>
 <button
 onclick={(e) => askDelete(event, e.currentTarget)}
 type="button"
 data-asks="delete-event"
 class="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
 title="Supprimer"
 >
 <Trash2 size={18} />
 </button>
 </div>
 </td>
 </tr>
 {/each}
 </tbody>
 {/each}
 </table>
 </SlidingBox>

 <!-- Card view for mobile -->
 <div class="lg:hidden space-y-8">
 {#each groups as group (group.key)}
 <section class="space-y-4">
 {#if group.title}
 <h2 class="text-lg font-semibold text-foreground">{group.title}</h2>
 {/if}
 {#each group.events as event (event.id)}
 <div
 class="bg-background rounded-lg border border-border-card overflow-hidden cursor-pointer hover:border-foreground/30 transition-colors"
 onclick={(click) => openRow(click, event.id)}
 >
 <div class="p-4">
 <div class="flex gap-3 mb-3">
 {#if event.coverMedia?.url}
 <img
 src={event.coverMedia.url}
 alt=""
 class="w-16 h-16 object-cover rounded-lg flex-shrink-0"
 />
 {:else}
 <div class="w-16 h-16 bg-muted rounded-lg flex items-center justify-center flex-shrink-0">
 <Calendar size={24} class="text-muted-foreground" />
 </div>
 {/if}
 <div class="min-w-0 flex-1">
 <svelte:element this={group.title ? "h3" : "h2"} class="font-semibold text-foreground truncate">
 {adminEventTitle(event)}
 </svelte:element>
 <div class="flex items-center gap-1 text-sm text-foreground-alt mt-1">
 <MapPin size={14} class="flex-shrink-0" />
 <span class="truncate">{event.locationFr ?? event.locationEn ?? "—"}</span>
 </div>
 {@render standing(event)}
 </div>
 </div>

 <div class="flex flex-wrap items-center gap-2 mb-3">
 {#if event.visibility === 'public'}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-green-50 text-green-700"
 >
 <Eye size={12} />
 {VISIBILITY_LABELS.public}
 </span>
 {:else if event.visibility === 'private'}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-sky-50 text-sky-700"
 >
 <Lock size={12} />
 {VISIBILITY_LABELS.private}
 </span>
 {:else}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-muted text-foreground-alt"
 >
 <EyeOff size={12} />
 {VISIBILITY_LABELS.draft}
 </span>
 {/if}
 {@render spotlight(event)}
 <span
 class="inline-flex whitespace-nowrap items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-muted text-foreground-alt"
 >
 <Calendar size={12} />
 {datesOf(event)}
 </span>
 {#if event.visibility === 'draft' && data.completeness[event.id]}
 {@const completeness = data.completeness[event.id]}
 <span
 class="inline-flex items-center px-2 py-1 text-xs font-medium rounded-full bg-muted text-foreground-alt"
 title={completenessTitle(completeness)}
 aria-label={completenessTitle(completeness)}
 >
 {completeness.complete}/{completeness.total}
 </span>
 {/if}
 </div>

 <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border-card">
 <a
 href="/admin/events/{event.id}"
 class="flex min-h-11 items-center gap-1 px-3 py-1.5 text-sm font-medium text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 >
 <Edit size={16} />
 Modifier
 </a>
 <button
 type="button"
 onclick={() => openDuplicateDialog(event)}
 class="flex min-h-11 items-center gap-1 px-3 py-1.5 text-sm font-medium text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 >
 <Copy size={16} />
 Dupliquer
 </button>
 <button
 onclick={(e) => askDelete(event, e.currentTarget)}
 type="button"
 data-asks="delete-event"
 class="flex min-h-11 items-center gap-1 px-3 py-1.5 text-sm font-medium text-red-700 dark:text-red-300 hover:bg-muted rounded-lg transition-colors"
 >
 <Trash2 size={16} />
 Supprimer
 </button>
 </div>
 </div>
 </div>
 {/each}
 </section>
 {/each}
 </div>
 {/if}
</div>

<Question bind:this={question} />

<Modal
    bind:isOpen={keptOpen}
    title={kept ? adminEventTitle(kept.event) : undefined}
    description={kept ? cannotDeleteEvent(kept.reservations) : undefined}
>
    <div class="flex flex-wrap justify-end gap-3 mt-6">
        <button
            type="button"
            onclick={() => (keptOpen = false)}
            class="px-6 py-2.5 min-h-11 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium"
        >
            Fermer
        </button>
        <a
            href="/admin/events/{kept?.event.id}"
            class="inline-flex items-center px-6 py-2.5 min-h-11 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium"
        >
            Ouvrir l’événement
        </a>
    </div>
</Modal>

<DuplicateEventDialog
    bind:isOpen={duplicateDialogOpen}
    eventId={duplicatedEvent?.id ?? null}
    eventTitle={duplicatedEvent ? adminEventTitle(duplicatedEvent) : ""}
    servedKinds={duplicatedEvent ? (data.servedKinds[duplicatedEvent.id] ?? []) : []}
    timeZone={duplicatedEvent?.timeZone}
/>

<NewEventDialog bind:isOpen={creating} />
