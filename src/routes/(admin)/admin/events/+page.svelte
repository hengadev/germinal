<script lang="ts">
    import { enhance } from "$app/forms";
    import { goto } from "$app/navigation";
    import {
        Plus,
        Calendar,
        MapPin,
        Eye,
        EyeOff,
        Edit,
        Trash2,
        X,
        Tag,
        Lock,
        Copy,
    } from "@lucide/svelte";
    import type { PageData, ActionData } from "./$types";
    import { browser } from "$app/env";
    import Drawer from "#lib/components/ui/Drawer.svelte";
    import SendButton from "#lib/components/admin/SendButton.svelte";
    import SendProblem from "#lib/components/admin/SendProblem.svelte";
    import { sending } from "#lib/utils/sending.svelte.ts";
    import Modal from "#lib/components/ui/Modal.svelte";
    import DuplicateEventDialog from "#lib/components/admin/DuplicateEventDialog.svelte";
    import NewEventDialog from "#lib/components/admin/NewEventDialog.svelte";
    import SearchInput, { searchFromUrl } from "#lib/components/admin/SearchInput.svelte";
    import { fuzzyFilter } from "#lib/utils/fuzzy-search.ts";
    import { getToastContext } from "#lib/components/toast/state.svelte.ts";
    import { VISIBILITY_LABELS } from "#lib/utils/event-access.ts";
    import { adminEventTitle } from "#lib/utils/event-text.ts";
    import { dayOf } from "#lib/utils/event-time.ts";
    import { formatDay, plain, shortDate } from "#lib/utils/french-dates.ts";
    import type { EventCompleteness } from "#lib/utils/event-warnings.ts";
    import { DEFAULT_EVENT_LIST_SORT, EVENT_LIST_SORTS } from "#lib/utils/event-list-sort.ts";

    let {
        data,
        form,
    }: { data: PageData; form: ActionData & { success?: string } } = $props();

    const toast = getToastContext();

    // Detect if we're on mobile
    let isMobile = $state(false);

    if (browser) {
        isMobile = window.innerWidth < 768;
        window.addEventListener("resize", () => {
            isMobile = window.innerWidth < 768;
        });
    }

    // Event type
    type Event = (typeof data.events)[number];

    // The search, as typed: title, place and dates, in either language.
    let query = $state(searchFromUrl());
    const events = $derived(
        fuzzyFilter(data.events, query, (event) => [
            event.titleFr,
            event.titleEn,
            event.locationFr,
            event.locationEn,
            // As shown, then in figures: « 30/12/2026 ».
            ...[event.startDate, event.endDate].flatMap((date) =>
                date
                    ? [plain(formatDate(date, event.timeZone)), formatDay(dayOf(date, event.timeZone), { day: "2-digit", month: "2-digit", year: "numeric" })]
                    : []
            ),
        ])
    );

    // The list's filter, kept in the URL so it survives a reload.
    const FILTERS = [
        { value: "all", label: "Tous" },
        { value: "draft", label: "Brouillons" },
        { value: "private", label: "Privés" },
        { value: "public", label: "Publics" },
        { value: "portfolio", label: "Portfolio" },
    ] as const;
    const EMPTY_FILTER_LABELS: Record<string, string> = {
        draft: "Aucun brouillon",
        private: "Aucun événement privé",
        public: "Aucun événement public",
        portfolio: "Aucun événement dans le Portfolio",
    };

    // Dialog state
    let deleteDialogOpen = $state(false);

    // Currently selected event for delete
    let selectedEvent: Event | null = $state(null);

    // « Nouvel événement » asks how the guests pay: the answer creates it.
    let creating = $state(false);

    const remove = sending({
        says: "button",
        reset: false,
        done: ({ success }) => {
            deleteDialogOpen = false;
            toast.success("Succès", success ?? "Événement supprimé");
        },
    });

 // « Dupliquer » (issue 046): asks for the copy's Days first.
 let duplicateDialogOpen = $state(false);
 let duplicatedEvent: Event | null = $state(null);
 function openDuplicateDialog(event: Event) {
 duplicatedEvent = event;
 duplicateDialogOpen = true;
 }

 function openDeleteDialog(event: Event) {
 selectedEvent = event;
 remove.clear();
 deleteDialogOpen = true;
 }

 // A Draft may have no Days, hence no dates (issue 036). Its Days are on the Event's clock.
 function formatDate(date: Date | string | null, timeZone: string): string {
 return date ? shortDate(date, timeZone) : "—";
 }

 // The filter, the order and the search share the URL: changing one keeps the others.
 function listHref(filter: string, sort: string): string {
 const params = new URLSearchParams();
 if (filter !== "all") params.set("filter", filter);
 if (sort !== DEFAULT_EVENT_LIST_SORT) params.set("sort", sort);
 if (query.trim()) params.set("q", query.trim());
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

<div class="container mx-auto px-4 py-8 lg:py-12">
 <div
 class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-8"
 >
 <div>
 <h1 class="text-3xl lg:text-4xl font-bold mb-2">Événements</h1>
 <p class="text-muted-foreground">Gérez vos événements</p>
 </div>
 <div class="flex flex-col sm:flex-row sm:items-center gap-3">
 <SearchInput bind:value={query} label="Rechercher un événement" placeholder="Rechercher : titre, lieu, date…" />
 <button
 type="button"
 onclick={() => (creating = true)}
 class="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors cursor-pointer"
 >
 <Plus size={18} />
 <span class="whitespace-nowrap">Nouvel événement</span>
 </button>
 </div>
 </div>

 <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
 <nav aria-label="Filtrer les événements" class="flex flex-wrap gap-2">
 {#each FILTERS as f (f.value)}
 <a
 href={listHref(f.value, data.sort)}
 aria-current={data.filter === f.value ? "page" : undefined}
 class="px-3 py-1.5 text-sm rounded-full border transition-colors {data.filter === f.value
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
 onchange={(e) => goto(listHref(data.filter, e.currentTarget.value), { reset: false })}
 class="px-3 py-1.5 text-sm border border-border-input rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-foreground cursor-pointer"
 >
 {#each EVENT_LIST_SORTS as option (option.value)}
 <option value={option.value}>{option.label}</option>
 {/each}
 </select>
 </label>
 </div>

 {#if data.events.length > 0 && events.length === 0}
 <div class="bg-background rounded-lg border border-border-card p-12 text-center">
 <p class="text-muted-foreground">Aucun événement ne correspond à « {query.trim()} ».</p>
 <button type="button" onclick={() => (query = "")} class="mt-3 text-sm font-medium text-foreground underline underline-offset-4 hover:opacity-80 cursor-pointer">Effacer la recherche</button>
 </div>
 {:else if data.events.length === 0 && data.filter !== "all"}
 <div class="bg-background rounded-lg border border-border-card p-12 text-center">
 <p class="text-muted-foreground">{EMPTY_FILTER_LABELS[data.filter]}</p>
 </div>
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
 <div
 class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block"
 >
 <table class="w-full">
 <thead class="bg-muted border-b border-border-card">
 <tr>
 <th
 class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Événement
 </th>
 <th
 class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Date
 </th>
 <th
 class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Lieu
 </th>
 <th
 class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Visibilité
 </th>
 <th
 class="px-6 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider"
 >
 Actions
 </th>
 </tr>
 </thead>
 <tbody class="divide-y divide-border-card">
 {#each events as event (event.id)}
 <tr
 class="hover:bg-muted transition-colors cursor-pointer"
 onclick={() => goto(`/admin/events/${event.id}`)}
 >
 <td class="px-6 py-4">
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
 <p class="font-medium text-foreground truncate">
 {adminEventTitle(event)}
 </p>
 </div>
 </div>
 </td>
 <td class="px-6 py-4">
 <div class="text-sm">
 <p class="font-medium text-foreground">
 {formatDate(event.startDate, event.timeZone)}
 </p>
 <p class="text-muted-foreground">
 {formatDate(event.endDate, event.timeZone)}
 </p>
 </div>
 </td>
 <td class="px-6 py-4">
 <div class="flex items-center gap-1 text-sm text-foreground-alt">
 <MapPin size={16} class="flex-shrink-0" />
 <span class="truncate">{event.locationFr ?? event.locationEn ?? "—"}</span>
 </div>
 </td>
 <td class="px-6 py-4">
 <div class="flex items-center gap-2">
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
 {#if event.isSpotlight}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-amber-50 text-amber-700"
 >
 <Tag size={12} />
 À la une
 </span>
 {/if}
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
 <td class="px-6 py-4">
 <div class="flex items-center justify-end gap-2">
 <a
 href="/admin/events/{event.id}"
 class="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 title="Modifier"
 >
 <Edit size={18} />
 </a>
 <button
 onclick={(e) => {
 e.stopPropagation();
 openDuplicateDialog(event);
 }}
 class="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 title="Dupliquer"
 aria-label="Dupliquer"
 >
 <Copy size={18} />
 </button>
 <button
 onclick={(e) => {
 e.stopPropagation();
 openDeleteDialog(event);
 }}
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
 </table>
 </div>

 <!-- Card view for mobile -->
 <div class="lg:hidden space-y-4">
 {#each events as event (event.id)}
 <div
 class="bg-background rounded-lg border border-border-card overflow-hidden cursor-pointer hover:border-foreground/30 transition-colors"
 onclick={() => goto(`/admin/events/${event.id}`)}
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
 <h2 class="font-semibold text-foreground truncate">
 {adminEventTitle(event)}
 </h2>
 <div class="flex items-center gap-1 text-sm text-foreground-alt mt-1">
 <MapPin size={14} class="flex-shrink-0" />
 <span class="truncate">{event.locationFr ?? event.locationEn ?? "—"}</span>
 </div>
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
 {#if event.isSpotlight}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-amber-50 text-amber-700"
 >
 <Tag size={12} />
 À la une
 </span>
 {/if}
 <span
 class="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full bg-muted text-foreground-alt"
 >
 <Calendar size={12} />
 {formatDate(event.startDate, event.timeZone)}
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

 <div class="flex items-center justify-between gap-2 pt-3 border-t border-border-card">
 <a
 href="/admin/events/{event.id}"
 class="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 >
 <Edit size={16} />
 Modifier
 </a>
 <button
 onclick={(e) => {
 e.stopPropagation();
 openDuplicateDialog(event);
 }}
 class="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 >
 <Copy size={16} />
 Dupliquer
 </button>
 <button
 onclick={(e) => {
 e.stopPropagation();
 openDeleteDialog(event);
 }}
 class="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-red-600 hover:text-red-900 hover:bg-red-50 rounded-lg transition-colors"
 >
 <Trash2 size={16} />
 Supprimer
 </button>
 </div>
 </div>
 </div>
 {/each}
 </div>
 {/if}
</div>

<!-- Delete Event Dialog/Drawer -->
{#if isMobile}
 <Drawer bind:isOpen={deleteDialogOpen}>
 <div
 class="sticky top-0 bg-background pb-4 border-b border-border-card -mx-4 px-4 -mt-4 pt-4 z-10"
 >
 <div class="flex items-center justify-between mb-2">
 <h2 class="text-xl font-semibold tracking-tight">
 Supprimer l'Événement
                </h2>
                <button
                    type="button"
                    onclick={() => (deleteDialogOpen = false)}
                    class="p-2 hover:bg-muted rounded-md transition-colors"
                >
                    <X class="text-foreground size-5" />
                </button>
            </div>
            <p class="text-muted-foreground text-sm">
                Êtes-vous sûr de vouloir supprimer "{selectedEvent ? adminEventTitle(selectedEvent) : ""}" ? Cette
                action ne peut pas être annulée.
            </p>
        </div>

        <div class="pt-4">
            <form method="POST" action="?/deleteEvent" use:enhance={remove.enhance}>
                <input type="hidden" name="id" value={selectedEvent?.id} />

                <div class="flex w-full justify-end gap-3">
                    <button
                        type="button"
                        onclick={() => (deleteDialogOpen = false)}
                        class="px-4 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm"
                    >
                        Annuler
                    </button>
                    <SendButton busy={remove.busy} doing="Suppression…"
                        class="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm"
                    >
                        Supprimer
                    </SendButton>
                </div>
             <SendProblem problem={remove.problem} />
            </form>
        </div>
    </Drawer>
{:else}
    <Modal
        bind:isOpen={deleteDialogOpen}
        title="Supprimer l'Événement"
 description="Êtes-vous sûr de vouloir supprimer '{selectedEvent ? adminEventTitle(selectedEvent) : ""}' ? Cette action ne peut pas être annulée."
    >
        <form method="POST" action="?/deleteEvent" use:enhance={remove.enhance} class="mt-6">
            <input type="hidden" name="id" value={selectedEvent?.id} />

            <div class="flex w-full justify-end gap-3">
                <button
                    type="button"
                    onclick={() => (deleteDialogOpen = false)}
                    class="px-6 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium"
                >
                    Annuler
                </button>
                <SendButton busy={remove.busy} doing="Suppression…"
                    class="px-6 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium"
                >
                    Supprimer
                </SendButton>
            </div>
         <SendProblem problem={remove.problem} />
        </form>
    </Modal>
{/if}

<DuplicateEventDialog
    bind:isOpen={duplicateDialogOpen}
    eventId={duplicatedEvent?.id ?? null}
    eventTitle={duplicatedEvent ? adminEventTitle(duplicatedEvent) : ""}
    servedKinds={duplicatedEvent ? (data.servedKinds[duplicatedEvent.id] ?? []) : []}
    timeZone={duplicatedEvent?.timeZone}
/>

<NewEventDialog bind:isOpen={creating} />
