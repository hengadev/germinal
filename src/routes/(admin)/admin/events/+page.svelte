<script lang="ts">
    import { columnsOf } from '#lib/utils/table-head.ts';
    import { enhance } from "$app/forms";
    import { goto, refreshAll } from "$app/navigation";
    import {
        Plus,
        Calendar,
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
    import RowActions from "#lib/components/admin/RowActions.svelte";
    import type { RowActionItem } from "#lib/components/admin/row-actions.ts";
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

 // A click on the row opens the Event, one on what the row holds does its own thing. One that
 // ends a selection of text opens nothing.
 function openRow(click: MouseEvent, id: string) {
 if ((click.target as Element).closest("a, button") || window.getSelection()?.toString()) return;
 const href = `/admin/events/${id}`;
 if (click.ctrlKey || click.metaKey) window.open(href, "_blank", "noopener");
 else goto(href);
 }

 function actionsOf(event: Event): RowActionItem[] {
     return [
         { label: "Modifier", icon: Edit, href: `/admin/events/${event.id}` },
         { label: "Dupliquer", icon: Copy, run: () => openDuplicateDialog(event) },
         { label: "Supprimer", icon: Trash2, danger: true, run: (from) => askDelete(event, from) },
     ];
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

 // A phone: the photo, the name over its dates and place, then where it stands, and the ⋮.
 // A computer: where it stands is a column beside the name.
 const LINE =
     "grid cursor-pointer grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2.5 transition-colors hover:bg-muted/50 lg:grid-cols-[3rem_minmax(0,1fr)_19rem_2.75rem] lg:gap-x-5";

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
 <title>Événements · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-3 lg:py-8">
 <div
 class="flex items-center justify-between gap-3 mb-3 lg:mb-8"
 >
 <div class="min-w-0">
 <h1 class="text-2xl font-semibold text-foreground lg:mb-1">Événements</h1>
 <p class="text-muted-foreground max-lg:hidden">Gérez vos événements</p>
 </div>
 <button
 type="button"
 onclick={() => (creating = true)}
 class="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-base text-background transition-colors hover:bg-foreground/85 cursor-pointer max-sm:w-11 max-sm:px-0"
 >
 <Plus size={18} aria-hidden="true" />
 <span class="whitespace-nowrap max-sm:sr-only">Nouvel événement</span>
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
 <SearchInput bind:value={list.typed.q} label="Rechercher un événement" placeholder="Titre, lieu, date…" />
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
 <span>Créer un événement</span>
 </button>
 </div>
 {:else}
 <!-- One line an Event, the same at every width: its photo, its name over its dates and its
      place, then where it stands. On a computer, where it stands has its own column. -->
 <div data-events class="space-y-6">
 {#each groups as group (group.key)}
 <section>
 {#if group.title}
 <h2 class="px-1 pb-2.5 text-[1.3rem] leading-tight text-foreground lg:text-[1.5rem]">{group.title}</h2>
 {/if}
 <div class="table-frame">
 <div class="table-head {columnsOf(LINE)}" aria-hidden="true">
 	<span></span>
 	<span>Événement</span>
 	<span>Où il en est</span>
 	<span></span>
 </div>
 <ul>
 {#each group.events as event (event.id)}
 {@const stands = data.standings?.[event.id]}
 {@const completeness = event.visibility === 'draft' ? data.completeness[event.id] : null}
 {@const Mark = event.visibility === 'public' ? Eye : event.visibility === 'private' ? Lock : EyeOff}
 <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
 <li class={LINE} onclick={(click) => openRow(click, event.id)}>
 {#if event.coverMedia?.url}
 <img src={event.coverMedia.url} alt="" class="row-span-2 size-12 rounded-2xl object-cover" />
 {:else}
 <div class="row-span-2 flex size-12 items-center justify-center rounded-2xl bg-muted">
 <Calendar size={18} strokeWidth={1.5} class="text-muted-foreground" />
 </div>
 {/if}
 <div class="min-w-0">
 <svelte:element this={group.title ? "h3" : "h2"} class="text-[1.0625rem] leading-snug font-medium text-foreground">
 <a href="/admin/events/{event.id}" class="line-clamp-2 break-words hover:underline lg:line-clamp-1">{adminEventTitle(event)}</a>
 </svelte:element>
 <p class="truncate text-[0.9rem] leading-snug text-muted-foreground">
 <span class="note">{datesOf(event)}</span>
 {#if event.locationFr ?? event.locationEn}<span class="note">{event.locationFr ?? event.locationEn}</span>{/if}
 </p>
 </div>
 <!-- Where it stands: when and how full first, since a phone cuts the end of the line. A
      Draft is said in ink: it is not online yet. -->
 <p class="col-start-2 text-[0.9rem] leading-snug text-muted-foreground max-lg:truncate lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:text-[0.9375rem]">
 {#if stands?.when}<span class="note font-medium whitespace-nowrap text-foreground">{stands.when}</span>{/if}
 {#if stands?.places}<span class="note whitespace-nowrap">{stands.places}</span>{/if}
 <span class="note whitespace-nowrap {event.visibility === 'draft' ? 'font-medium text-foreground' : ''}">
 <Mark size={13} class="mr-0.5 inline align-[-0.1em]" aria-hidden="true" />{VISIBILITY_LABELS[event.visibility as keyof typeof VISIBILITY_LABELS] ?? VISIBILITY_LABELS.draft}
 {#if completeness}
 <span title={completenessTitle(completeness)} aria-label={completenessTitle(completeness)}>{completeness.complete}/{completeness.total}</span>
 {/if}
 </span>
 {#if event.isSpotlight}
 <span class="note whitespace-nowrap text-foreground">
 <Tag size={13} class="mr-0.5 inline align-[-0.1em]" aria-hidden="true" />{stands?.over ? "À la une, mais terminé" : "À la une"}
 </span>
 {#if stands?.over}
 <!-- The public ones: those to come are at the top. -->
 <a
 href="/admin/events?filter=public"
 class="inline-flex min-h-11 min-w-11 items-center font-medium text-foreground underline lg:min-h-0 lg:min-w-0"
 >
 Changer
 </a>
 {/if}
 {/if}
 </p>
 <div class="col-start-3 row-span-2 row-start-1 -mr-2 lg:col-start-4">
 <RowActions name={adminEventTitle(event)} list="events" actions={actionsOf(event)} />
 </div>
 </li>
 {/each}
 </ul>
 </div>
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

<style>
    /* A dot after each thing said of an Event but the last: a line that wraps never starts with one. */
    .note:not(:last-child)::after {
        content: "·";
        margin-inline: 0.45em 0.2em;
        font-weight: 400;
        color: var(--muted-foreground);
    }
</style>
