<script lang="ts">
    import { goto } from "$app/navigation";
    import {
        Plus,
        User,
        Briefcase,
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
    import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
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
    <div class="bg-background rounded-lg border border-border-card p-12 text-center">
        <User size={48} class="mx-auto mb-4 text-muted-foreground" />
        <h2 class="text-xl font-semibold text-foreground mb-2">Aucun talent pour le moment</h2>
        <p class="text-muted-foreground mb-6">Ajoutez votre premier talent pour commencer</p>
        <a
            href="/admin/talents/new"
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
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
    <!-- Table view for desktop -->
    <SlidingBox label="Talents" class="bg-background rounded-lg border border-border-card hidden lg:block">
        <table class="w-full">
            <thead class="bg-muted border-b border-border-card">
                <tr>
                    <th class="px-4 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Talent</th>
                    <th class="px-4 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Rôle</th>
                    <th class="px-4 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Bio</th>
                    <th class="px-4 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Statut</th>
                    <th class="px-4 xl:px-6 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Actions</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-border-card">
                {#each shown as talent (talent.id)}
                    <tr class="hover:bg-muted transition-colors cursor-pointer" onclick={(e) => openFromRow(e, talent)}>
                        <td class="px-4 xl:px-6 py-4">
                            <div class="flex items-center gap-4">
                                {#if talent.profileMedia?.url}
                                    <img src={talent.profileMedia.url} alt="{talent.firstName} {talent.lastName}" class="w-14 h-14 max-w-none shrink-0 object-cover rounded-full" />
                                {:else}
                                    <div class="w-14 h-14 shrink-0 bg-muted rounded-full flex items-center justify-center">
                                        <User size={24} class="text-muted-foreground" />
                                    </div>
                                {/if}
                                <a href="/admin/talents/{talent.id}" class="font-medium text-foreground hover:underline">{nameOf(talent)}</a>
                            </div>
                        </td>
                        <td class="px-4 xl:px-6 py-4">
                            <div class="flex items-center gap-2 text-sm text-foreground-alt">
                                <Briefcase size={16} />
                                <span class="truncate max-w-[200px]">{talent.roleFr || talent.roleEn}</span>
                            </div>
                        </td>
                        <td class="px-4 xl:px-6 py-4">
                            <p class="text-sm text-muted-foreground line-clamp-2 max-w-[300px]">{talent.bioFr || talent.bioEn}</p>
                        </td>
                        <td class="px-4 xl:px-6 py-4">
                            {#if talent.published}
                                <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 rounded-full">
                                    <Eye size={14} /> Publié
                                </span>
                            {:else}
                                <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-muted text-foreground-alt rounded-full">
                                    <EyeOff size={14} /> Brouillon
                                </span>
                            {/if}
                        </td>
                        <td class="px-4 xl:px-6 py-4">
                            <RowActions name={nameOf(talent)} list="talents" actions={actionsOf(talent)} />
                        </td>
                    </tr>
                {/each}
            </tbody>
        </table>
    </SlidingBox>

    <!-- Card view for mobile -->
    <div class="lg:hidden space-y-4">
        {#each shown as talent (talent.id)}
            <div
                class="bg-background rounded-lg border border-border-card p-4 cursor-pointer hover:border-foreground/30 transition-colors"
                onclick={(e) => openFromRow(e, talent)}
            >
                <div class="flex gap-4 mb-4">
                    {#if talent.profileMedia?.url}
                        <img src={talent.profileMedia.url} alt="{talent.firstName} {talent.lastName}" class="w-16 h-16 object-cover rounded-full flex-shrink-0" />
                    {:else}
                        <div class="w-16 h-16 bg-muted rounded-full flex items-center justify-center flex-shrink-0">
                            <User size={32} class="text-muted-foreground" />
                        </div>
                    {/if}
                    <div class="min-w-0 flex-1">
                        <h2 class="font-semibold text-foreground break-words">
                            <a href="/admin/talents/{talent.id}" class="hover:underline">{nameOf(talent)}</a>
                        </h2>
                        <div class="flex items-center gap-1 text-sm text-foreground-alt mt-1">
                            <Briefcase size={14} />
                            <span class="truncate">{talent.roleFr || talent.roleEn}</span>
                        </div>
                        <p class="text-sm text-muted-foreground line-clamp-2 mt-1">{talent.bioFr || talent.bioEn}</p>
                    </div>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border-card">
                    <div>
                        {#if talent.published}
                            <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 rounded-full">
                                <Eye size={14} /> Publié
                            </span>
                        {:else}
                            <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-muted text-foreground-alt rounded-full">
                                <EyeOff size={14} /> Brouillon
                            </span>
                        {/if}
                    </div>
                    <RowActions name={nameOf(talent)} list="talents" actions={actionsOf(talent)} card />
                </div>
            </div>
        {/each}
    </div>
    {/if}
{/if}

<Question bind:this={question} />
