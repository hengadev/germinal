<script lang="ts">
    import { goto } from "$app/navigation";
    import { browser } from "$app/env";
    import {
        Plus,
        User,
        Briefcase,
        Eye,
        EyeOff,
        Edit,
        Trash2,
    } from "@lucide/svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import TalentCategoriesTab from "#lib/components/admin/TalentCategoriesTab.svelte";
    import SearchInput, { searchFromUrl } from "#lib/components/admin/SearchInput.svelte";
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

    interface Category {
        id: string;
        name: string;
        displayNameEn: string;
        displayNameFr: string;
        slug: string;
        description?: string | null;
        icon?: string | null;
        color?: string | null;
        sortOrder: number;
        published: boolean;
        talentCount?: number;
    }

    interface Props {
        talents: Talent[];
        categories: Category[];
        form?: any;
    }

    let { talents, categories, form }: Props = $props();

    let isMobile = $state(false);
    if (browser) {
        isMobile = window.innerWidth < 768;
        window.addEventListener("resize", () => {
            isMobile = window.innerWidth < 768;
        });
    }

    let activeTab = $state<'talents' | 'categories'>('talents');

    // The search, as typed: name, role and category.
    let query = $state(searchFromUrl());
    const shown = $derived(
        fuzzyFilter(talents, query, (talent) => [
            talent.firstName,
            talent.lastName,
            talent.roleFr,
            talent.roleEn,
            talent.category?.displayNameFr,
            talent.category?.displayNameEn,
        ])
    );
    let catCreateDialogOpen = $state(false);

    let question = $state<Question>();

    const askDelete = (talent: Talent, from: EventTarget | null) =>
        question?.ask(
            {
                title: 'Supprimer le Talent',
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

<!-- Sub-tab navigation -->
<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
    <div class="flex border-b border-border-card">
        <button
            onclick={() => (activeTab = 'talents')}
            class="px-4 py-3 text-sm font-medium border-b-2 transition-colors -mb-px {activeTab === 'talents' ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground-alt'}"
        >
            Talents
        </button>
        <button
            onclick={() => (activeTab = 'categories')}
            class="px-4 py-3 text-sm font-medium border-b-2 transition-colors -mb-px {activeTab === 'categories' ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground-alt'}"
        >
            Catégories
        </button>
    </div>

    {#if activeTab === 'talents'}
        <a
            href="/admin/talents/new"
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors self-start"
        >
            <Plus size={18} />
            <span class="whitespace-nowrap">Nouveau Talent</span>
        </a>
    {:else}
        <button
            onclick={() => (catCreateDialogOpen = true)}
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors self-start"
        >
            <Plus size={18} />
            <span class="whitespace-nowrap">Nouvelle Catégorie</span>
        </button>
    {/if}
</div>

{#if activeTab === 'talents'}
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
                <span>Ajouter un Talent</span>
            </a>
        </div>
    {:else}
        <div class="mb-4">
            <SearchInput bind:value={query} label="Rechercher un talent" placeholder="Rechercher : nom, rôle, catégorie…" />
        </div>
        {#if shown.length === 0}
            <div class="bg-background rounded-lg border border-border-card p-12 text-center">
                <p class="text-muted-foreground">Aucun talent ne correspond à « {query.trim()} ».</p>
                <button type="button" onclick={() => (query = "")} class="mt-3 text-sm font-medium text-foreground underline underline-offset-4 hover:opacity-80 cursor-pointer">Effacer la recherche</button>
            </div>
        {:else}
        <!-- Table view for desktop -->
        <div class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block">
            <table class="w-full">
                <thead class="bg-muted border-b border-border-card">
                    <tr>
                        <th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Talent</th>
                        <th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Rôle</th>
                        <th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Bio</th>
                        <th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Statut</th>
                        <th class="px-6 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Actions</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-border-card">
                    {#each shown as talent (talent.id)}
                        <tr class="hover:bg-muted transition-colors cursor-pointer" onclick={() => goto(`/admin/talents/${talent.id}`)}>
                            <td class="px-6 py-4">
                                <div class="flex items-center gap-4">
                                    {#if talent.profileMedia?.url}
                                        <img src={talent.profileMedia.url} alt="{talent.firstName} {talent.lastName}" class="w-14 h-14 object-cover rounded-full" />
                                    {:else}
                                        <div class="w-14 h-14 bg-muted rounded-full flex items-center justify-center">
                                            <User size={24} class="text-muted-foreground" />
                                        </div>
                                    {/if}
                                    <div class="font-medium text-foreground">{talent.firstName} {talent.lastName}</div>
                                </div>
                            </td>
                            <td class="px-6 py-4">
                                <div class="flex items-center gap-2 text-sm text-foreground-alt">
                                    <Briefcase size={16} />
                                    <span class="truncate max-w-[200px]">{talent.roleFr || talent.roleEn}</span>
                                </div>
                            </td>
                            <td class="px-6 py-4">
                                <p class="text-sm text-muted-foreground line-clamp-2 max-w-[300px]">{talent.bioFr || talent.bioEn}</p>
                            </td>
                            <td class="px-6 py-4">
                                {#if talent.published}
                                    <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-foreground text-background rounded-full">
                                        <Eye size={14} /> Publié
                                    </span>
                                {:else}
                                    <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-muted text-foreground-alt rounded-full">
                                        <EyeOff size={14} /> Brouillon
                                    </span>
                                {/if}
                            </td>
                            <td class="px-6 py-4">
                                <div class="flex items-center justify-end gap-2">
                                    <a
                                        href="/admin/talents/{talent.id}"
                                        onclick={(e) => e.stopPropagation()}
                                        class="p-2 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                                        title="Modifier"
                                    >
                                        <Edit size={18} />
                                    </a>
                                    <button
                                        type="button"
                                        data-asks="delete-talent"
                                        onclick={(e) => { e.stopPropagation(); askDelete(talent, e.currentTarget); }}
                                        class="p-2 text-red-600 hover:text-red-900 hover:bg-red-50 rounded-lg transition-colors"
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
            {#each shown as talent (talent.id)}
                <div
                    class="bg-background rounded-lg border border-border-card p-4 cursor-pointer hover:border-foreground/30 transition-colors"
                    onclick={() => goto(`/admin/talents/${talent.id}`)}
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
                            <h2 class="font-semibold text-foreground truncate">{talent.firstName} {talent.lastName}</h2>
                            <div class="flex items-center gap-1 text-sm text-foreground-alt mt-1">
                                <Briefcase size={14} />
                                <span class="truncate">{talent.roleFr || talent.roleEn}</span>
                            </div>
                            <p class="text-sm text-muted-foreground line-clamp-2 mt-1">{talent.bioFr || talent.bioEn}</p>
                        </div>
                    </div>
                    <div class="flex items-center justify-between pt-3 border-t border-border-card">
                        <div>
                            {#if talent.published}
                                <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-foreground text-background rounded-full">
                                    <Eye size={14} /> Publié
                                </span>
                            {:else}
                                <span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-muted text-foreground-alt rounded-full">
                                    <EyeOff size={14} /> Brouillon
                                </span>
                            {/if}
                        </div>
                        <div class="flex items-center gap-2">
                            <a
                                href="/admin/talents/{talent.id}"
                                onclick={(e) => e.stopPropagation()}
                                class="p-2 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                                title="Modifier"
                            >
                                <Edit size={18} />
                            </a>
                            <button
                                type="button"
                                data-asks="delete-talent"
                                onclick={(e) => { e.stopPropagation(); askDelete(talent, e.currentTarget); }}
                                class="p-2 text-red-600 hover:text-red-900 hover:bg-red-50 rounded-lg transition-colors"
                                title="Supprimer"
                            >
                                <Trash2 size={18} />
                            </button>
                        </div>
                    </div>
                </div>
            {/each}
        </div>
        {/if}
    {/if}
{:else}
    <TalentCategoriesTab {categories} {isMobile} bind:createDialogOpen={catCreateDialogOpen} />
{/if}

<Question bind:this={question} />
