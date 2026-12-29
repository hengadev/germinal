<script lang="ts">
    import { refreshAll } from "$app/navigation";
    import ListNotLoaded from "#lib/components/admin/ListNotLoaded.svelte";
    import { ROLES_NOT_LOADED } from "#lib/utils/read-list.ts";
    import type { ActionData, PageData } from "./$types";
    import Tabs from "#lib/components/ui/bits-components/Tabs.svelte";
    import TabsList from "#lib/components/ui/bits-components/TabsList.svelte";
    import TabsTrigger from "#lib/components/ui/bits-components/TabsTrigger.svelte";
    import TabsContent from "#lib/components/ui/bits-components/TabsContent.svelte";
    import { listAddress } from "#lib/utils/list-address.svelte.ts";
    import { oneOf } from "#lib/utils/one-of.ts";

    let { data, form }: { data: PageData; form: ActionData } = $props();

    // The open tab is in the address, for a Back from a talent to find it.
    const list = listAddress({ inPage: ["onglet"] });
    const tab = $derived(oneOf(list.get("onglet"), ["staff", "roles", "admin"]) || "talents");

    import TalentsTab from "./TalentsTab.svelte";
    import StaffTab from "./StaffTab.svelte";
    import AdminTab from "./AdminTab.svelte";
    import RolesTab from "./RolesTab.svelte";

    let staffTab = $state<StaffTab>();
    let adminTab = $state<AdminTab>();

    interface Trigger {
        value: string;
        name: string;
    }

    let triggers: Trigger[] = [
        { value: "talents", name: "Talents" },
        { value: "staff", name: "Staff" },
        { value: "roles", name: "Rôles" },
        { value: "admin", name: "Admin" },
    ];
</script>

<svelte:head>
    <title>Équipe | Admin</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
    <div class="mb-8">
        <h1 class="text-3xl lg:text-4xl font-bold mb-2">Équipe</h1>
        <p class="text-muted-foreground">Gérer les talents, le staff, les rôles et les comptes admin</p>
    </div>

    <Tabs value={tab} onValueChange={(onglet) => list.choose({ onglet: onglet === "talents" ? "" : onglet })} class="space-y-4">
        <TabsList
            class="inline-flex items-center w-fit bg-transparent gap-2 md:gap-1 text-sm font-semibold border-b-1 border-border-card md:p-1 md:leading-[0.01em]"
        >
            {#each triggers as trigger}
                <TabsTrigger
                    value={trigger.value}
                    class="px-2 py-1.75 md:px-4 md:py-2 md:h-8 rounded-none bg-transparent border-b-3 data-[state=active]:shadow-none mb-[-2px] data-[state=active]:border-b-foreground data-[state=active]:text-foreground data-[state=inactive]:border-transparent data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:bg-transparent data-[state=inactive]:hover:text-foreground-alt transition-colors cursor-pointer"
                >
                    {trigger.name}
                </TabsTrigger>
            {/each}
        </TabsList>

        <TabsContent value="talents" class="p-6">
            <TalentsTab talents={data.talents} categories={data.categories} {form} />
        </TabsContent>
        <TabsContent value="staff" class="p-6">
            <StaffTab bind:this={staffTab} {form} textMessages={data.textMessages} onelsewhere={(id) => adminTab?.welcomeBack(id)} />
        </TabsContent>
        <TabsContent value="admin" class="p-6">
            <AdminTab bind:this={adminTab} {form} currentUserId={data.currentUserId} onelsewhere={(id) => staffTab?.welcomeBack(id)} />
        </TabsContent>
        <TabsContent value="roles" class="p-6">
            {#if data.staffRoles}
                <RolesTab {form} roles={data.staffRoles} />
            {:else}
                <div class="bg-background border border-border-card rounded-lg p-8">
                    <ListNotLoaded text={ROLES_NOT_LOADED} retry={() => refreshAll()} class="justify-center" />
                </div>
            {/if}
        </TabsContent>
    </Tabs>
</div>
