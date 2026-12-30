<script lang="ts">
    import { Plus } from "@lucide/svelte";
    import TalentCategoriesTab from "#lib/components/admin/TalentCategoriesTab.svelte";
    import Tabs from "#lib/components/ui/bits-components/Tabs.svelte";
    import TabsList from "#lib/components/ui/bits-components/TabsList.svelte";
    import TabsTrigger from "#lib/components/ui/bits-components/TabsTrigger.svelte";
    import TabsContent from "#lib/components/ui/bits-components/TabsContent.svelte";
    import { listAddress } from "#lib/utils/list-address.svelte.ts";
    import { oneOf } from "#lib/utils/one-of.ts";
    import TalentsTab from "./TalentsTab.svelte";
    import type { PageData } from "./$types";

    let { data }: { data: PageData } = $props();

    // The open tab is in the address: a reload and a Back find it.
    const list = listAddress({ inPage: ["onglet"] });
    const tab = $derived(oneOf(list.get("onglet"), ["categories"]) || "talents");

    let creating = $state(false);

    const triggers = [
        { value: "talents", name: "Talents" },
        { value: "categories", name: "Catégories" },
    ];
    const add = "inline-flex min-h-11 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors self-start cursor-pointer";
</script>

<svelte:head>
    <title>Talents · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
    <div class="mb-8">
        <h1 class="text-2xl font-semibold text-foreground mb-2">Talents</h1>
        <p class="text-muted-foreground">Les personnes présentées sur le site</p>
    </div>

    <Tabs value={tab} onValueChange={(onglet) => list.choose({ onglet: onglet === "talents" ? "" : onglet })} class="space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <TabsList
                class="inline-flex items-center w-fit bg-transparent gap-2 md:gap-1 text-sm font-semibold border-b-1 border-border-card md:p-1"
            >
                {#each triggers as trigger (trigger.value)}
                    <TabsTrigger
                        value={trigger.value}
                        class="min-h-11 px-4 py-2 rounded-none bg-transparent border-b-3 data-[state=active]:shadow-none mb-[-2px] data-[state=active]:border-b-foreground data-[state=active]:text-foreground data-[state=inactive]:border-transparent data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:bg-transparent data-[state=inactive]:hover:text-foreground-alt transition-colors cursor-pointer"
                    >
                        {trigger.name}
                    </TabsTrigger>
                {/each}
            </TabsList>

            {#if tab === "talents"}
                <a href="/admin/talents/new" class={add}>
                    <Plus size={18} />
                    <span class="whitespace-nowrap">Nouveau talent</span>
                </a>
            {:else}
                <button type="button" onclick={() => (creating = true)} class={add}>
                    <Plus size={18} />
                    <span class="whitespace-nowrap">Nouvelle catégorie</span>
                </button>
            {/if}
        </div>

        <!-- Only the open tab is drawn: each has its own window that asks, and its own « / ». -->
        <TabsContent value="talents" class="md:px-2">
            {#if tab === "talents"}
                <TalentsTab talents={data.talents} />
            {/if}
        </TabsContent>
        <TabsContent value="categories" class="md:px-2">
            {#if tab === "categories"}
                <TalentCategoriesTab categories={data.categories} bind:createDialogOpen={creating} />
            {/if}
        </TabsContent>
    </Tabs>
</div>
