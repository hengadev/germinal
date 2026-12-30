<script lang="ts">
    import { columnsOf } from '#lib/utils/table-head.ts';
    import { goto } from "$app/navigation";
    import {
        Plus,
        User,
        Eye,
        EyeOff,
        Edit,
        Trash2,
    } from "@lucide/svelte";
    import RowActions from "#lib/components/admin/RowActions.svelte";
    import type { RowActionItem } from "#lib/components/admin/row-actions.ts";
    import Question from "#lib/components/admin/Question.svelte";
    import SearchInput from "#lib/components/admin/SearchInput.svelte";
    import NoResult from "#lib/components/admin/NoResult.svelte";
    import ResetFilters from "#lib/components/admin/ResetFilters.svelte";
    import { listAddress } from "#lib/utils/list-address.svelte.ts";
    import { fuzzyFilter } from "#lib/utils/fuzzy-search.ts";

    interface Talent {
        id: string;
        firstName: string;
        lastName: string;
        roleEn: string;
        roleFr?: string;
        bioEn: string;
        bioFr?: string;
        category?: { displayNameFr: string; displayNameEn: string } | null;
        published: boolean;
        profileMedia?: { url: string } | null;
    }

    let { talents }: { talents: Talent[] } = $props();

    // The search, kept in the address: name, role and category.
    const list = listAddress({ typed: ["q"], inPage: ["q"] });
    const shown = $derived(
        fuzzyFilter(talents, list.typed.q, (talent) => [
            talent.firstName,
            talent.lastName,
            talent.roleFr,
            talent.roleEn,
            talent.category?.displayNameFr,
            talent.category?.displayNameEn,
        ])
    );
    let question = $state<Question>();

    // A link or a button of the row does its own thing.
    function openFromRow(event: MouseEvent, talent: Talent) {
        if (!(event.target as Element).closest('a, button')) goto(`/admin/talents/${talent.id}`);
    }

    // A phone: the portrait, the name over the role, the ⋮. A computer: the bio beside the name.
    const LINE =
        "grid cursor-pointer grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2 transition-colors hover:bg-muted/50 lg:grid-cols-[3rem_minmax(0,1fr)_minmax(0,1.4fr)_2.75rem] lg:gap-x-5";

    const nameOf = (talent: Talent) => `${talent.firstName} ${talent.lastName}`;
    const actionsOf = (talent: Talent): RowActionItem[] => [
        { label: 'Modifier', icon: Edit, href: `/admin/talents/${talent.id}` },
        { label: 'Supprimer', icon: Trash2, danger: true, run: (from) => askDelete(talent, from) },
    ];

    const askDelete = (talent: Talent, from: EventTarget | null) =>
        question?.ask(
            {
                title: 'Supprimer le talent',
                text: `Êtes-vous sûr de vouloir supprimer « ${talent.firstName} ${talent.lastName} » ? Cette action ne peut pas être annulée.`,
                confirm: 'Supprimer le talent',
                doing: 'Suppression…',
                action: '?/deleteTalent',
                fields: { id: talent.id },
                saved: 'Talent supprimé',
            },
            from,
        );
</script>

{#if talents.length === 0}
    <div class="rounded-[1.625rem] bg-muted p-12 text-center">
        <User size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
        <h2 class="text-xl font-semibold text-foreground mb-2">Aucun talent pour le moment</h2>
        <p class="text-muted-foreground mb-6">Ajoutez votre premier talent pour commencer</p>
        <a
            href="/admin/talents/new"
            class="inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground px-5 py-2 text-background transition-colors hover:opacity-90"
        >
            <Plus size={18} />
            <span>Ajouter un talent</span>
        </a>
    </div>
{:else}
    <p class="mb-3 text-sm text-foreground-alt">{talents.length} {talents.length > 1 ? "talents" : "talent"}</p>
    <div class="mb-4 flex items-center gap-3">
        <SearchInput bind:value={list.typed.q} label="Rechercher un talent" placeholder="Nom, rôle, catégorie…" />
        <!-- On a phone the field takes the whole line: its ✕ does the same. -->
        <div class="hidden sm:block">
            <ResetFilters shown={list.typed.q.trim() !== ""} onreset={() => list.clear()} />
        </div>
    </div>
    {#if shown.length === 0}
        <NoResult onreset={() => list.clear()} />
    {:else}
    <!-- One line a talent, the same at every width: the portrait, the name over the role and
         whether it is online, then the ⋮. A computer adds the start of the bio. -->
    <div class="table-frame">
    <div class="table-head {columnsOf(LINE)}" aria-hidden="true">
    	<span></span>
    	<span>Talent</span>
    	<span>Présentation</span>
    	<span></span>
    </div>
    <ul aria-label="Talents">
        {#each shown as talent (talent.id)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
            <li class={LINE} onclick={(e) => openFromRow(e, talent)}>
                {#if talent.profileMedia?.url}
                    <img src={talent.profileMedia.url} alt="" class="row-span-2 size-12 max-w-none rounded-full object-cover" />
                {:else}
                    <div class="row-span-2 flex size-12 items-center justify-center rounded-full bg-muted">
                        <User size={18} strokeWidth={1.5} class="text-muted-foreground" />
                    </div>
                {/if}
                <p class="min-w-0 text-[1.0625rem] leading-snug font-medium text-foreground">
                    <!-- The keyboard opens it by its name; the mouse and the finger, from anywhere in the line. -->
                    <a href="/admin/talents/{talent.id}" class="block truncate hover:underline">{nameOf(talent)}</a>
                </p>
                <p class="col-start-2 truncate text-[0.9rem] leading-snug text-muted-foreground">
                    {#if talent.roleFr || talent.roleEn}<span class="note">{talent.roleFr || talent.roleEn}</span>{/if}
                    <!-- A draft is said in ink: it is not online yet. -->
                    <span class="note whitespace-nowrap {talent.published ? '' : 'font-medium text-foreground'}">
                        {#if talent.published}
                            <Eye size={13} class="mr-0.5 inline align-[-0.1em]" aria-hidden="true" />Publié
                        {:else}
                            <EyeOff size={13} class="mr-0.5 inline align-[-0.1em]" aria-hidden="true" />Brouillon
                        {/if}
                    </span>
                </p>
                <p class="col-start-3 row-span-2 row-start-1 line-clamp-2 text-[0.9375rem] leading-snug text-muted-foreground max-lg:hidden">
                    {talent.bioFr || talent.bioEn}
                </p>
                <div class="col-start-3 row-span-2 row-start-1 -mr-2 lg:col-start-4">
                    <RowActions name={nameOf(talent)} list="talents" actions={actionsOf(talent)} />
                </div>
            </li>
        {/each}
    </ul>
    </div>
    {/if}
{/if}

<Question bind:this={question} />

<style>
    /* A dot between two things said of a talent. */
    .note:not(:last-child)::after {
        content: '·';
        margin-inline: 0.45em 0.2em;
        font-weight: 400;
        color: var(--muted-foreground);
    }
</style>
