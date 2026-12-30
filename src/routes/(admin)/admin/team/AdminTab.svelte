<script lang="ts">
	import { PARIS, shortDate } from '#lib/utils/french-dates.ts';
    import { onMount } from 'svelte';
    import { Loader2, Plus, UserX } from "@lucide/svelte";
    import type { ActionData } from "./$types";
    import ListNotLoaded from "#lib/components/admin/ListNotLoaded.svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import SlidingBox from "#lib/components/admin/SlidingBox.svelte";
    import ValuesCard from "#lib/components/admin/ValuesCard.svelte";
    import { readList } from "#lib/utils/read-list.ts";
    import type { SleepingAccount, TeamAccount } from "#lib/utils/team-account.ts";
    import AccountActions from "./AccountActions.svelte";
    import AccountState from "./AccountState.svelte";
    import DeactivatedAccounts from "./DeactivatedAccounts.svelte";
    import EditAccount from "./EditAccount.svelte";
    import NewAccount from "./NewAccount.svelte";
    import { askDeactivate, askLink, askReactivate, listToComeBackTo, routeOf } from "./team-asks.ts";

    interface Props {
        form?: ActionData;
        currentUserId: string;
        /** An account that has just been reactivated belongs to the other tab. */
        onelsewhere?: (id: string) => void;
    }

    let { currentUserId, onelsewhere }: Props = $props();

    let adminList = $state<TeamAccount[]>([]);
    const working = $derived(adminList.filter((account) => !account.deactivatedAt));
    const deactivated = $derived(adminList.filter((account) => account.deactivatedAt));
    /** Reactivated since the page is open. */
    let back = $state<string[]>([]);
    let loading = $state(true);
    /** Nothing is known of the accounts: not the same as none. */
    let unread = $state(false);
    let showCreateForm = $state(false);

    async function loadAdmins(quiet = false) {
        if (!quiet) loading = true;
        const accounts = await readList<TeamAccount[]>(routeOf("admin"));
        if (accounts) adminList = accounts;
        unread = !accounts;
        loading = false;
    }

    onMount(() => {
        loadAdmins();
    });

    /** An account of this list is back, from here or from the other tab. */
    export function welcomeBack(id: string) {
        back.push(id);
        return loadAdmins(true);
    }

    /** Someone who was in the other list comes back there. */
    const cameBack = (account: SleepingAccount) =>
        listToComeBackTo(account) === "admin" ? welcomeBack(account.id) : (onelsewhere?.(account.id), loadAdmins(true));

    let question = $state<Question>();
    let editor = $state<EditAccount>();

    const askForLink = (account: TeamAccount, from: EventTarget | null) =>
        question?.ask(
            askLink("admin", account, () => {
                // Not the whole list again: only this line has changed.
                if (account.invitation) account.invitation = "waiting";
            }),
            from,
        );

    /** The address of the new account belongs to a deactivated one. */
    const askForReturn = (account: SleepingAccount, text: string, from: EventTarget | null) =>
        question?.ask(
            askReactivate("admin", account, text, () => {
                showCreateForm = false;
                return cameBack(account);
            }),
            from,
        );

    const formatDate = (date: Date | string) => shortDate(new Date(date), PARIS);
</script>

<div class="space-y-6">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
            <h2 class="text-2xl font-semibold">Comptes Admin</h2>
            <p class="text-muted-foreground">Gérer les comptes et accès du back-office</p>
        </div>
        <button
            onclick={() => (showCreateForm = true)}
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
        >
            <Plus size={18} />
            <span>Ajouter un compte admin</span>
        </button>
    </div>

    <!-- Create Admin Form -->
    {#if showCreateForm}
        <NewAccount
            list="admin"
            oncancel={() => (showCreateForm = false)}
            oncreated={() => {
                showCreateForm = false;
                return loadAdmins(true);
            }}
            onsleeping={askForReturn}
        />
    {/if}

    <!-- Admin List -->
    {#if loading}
        <div class="bg-background border border-border-card rounded-lg p-8 text-center">
            <Loader2 size={32} class="animate-spin mx-auto text-muted-foreground" />
            <p class="text-muted-foreground mt-4">Chargement des comptes admin...</p>
        </div>
    {:else if unread}
        <div class="bg-background border border-border-card rounded-lg p-8">
            <ListNotLoaded text="Les comptes admin n’ont pas pu être chargés." retry={() => loadAdmins(true)} class="justify-center" />
        </div>
    {:else if working.length === 0}
        <div class="bg-background border border-border-card rounded-lg p-8 text-center">
            <UserX size={48} class="mx-auto text-muted-foreground mb-4" />
            <h3 class="text-lg font-semibold text-foreground mb-2">Aucun compte admin</h3>
            <p class="text-muted-foreground mb-4">
                Créez des comptes admin pour donner accès au back-office à d'autres membres de l'équipe.
            </p>
            <button
                onclick={() => (showCreateForm = true)}
                class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
            >
                <Plus size={18} />
                <span>Ajouter le premier compte admin</span>
            </button>
        </div>
    {:else}
        <SlidingBox label="Administrateurs" class="hidden lg:block bg-background border border-border-card rounded-lg">
                <table class="w-full">
                    <thead class="bg-muted border-b border-border-card">
                        <tr>
                            <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Administrateur
                            </th>
                            <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Rôle
                            </th>
                            <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider whitespace-nowrap">
                                Créé le
                            </th>
                            <th class="px-4 xl:px-6 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-border-card">
                        {#each working as admin (admin.id)}
                            {@const isSelf = admin.id === currentUserId}
                            <tr class="hover:bg-muted/50 transition-colors">
                                <td class="px-4 xl:px-6 py-4">
                                    <div class="flex items-center gap-3">
                                        <div class="w-8 h-8 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                                            <span class="text-xs font-semibold text-primary uppercase">
                                                {admin.firstName[0]}{admin.lastName[0]}
                                            </span>
                                        </div>
                                        <div>
                                            <p class="text-sm font-medium text-foreground">
                                                {admin.firstName} {admin.lastName}
                                                {#if isSelf}
                                                    <span class="text-xs text-muted-foreground">(vous)</span>
                                                {/if}
                                            </p>
                                            <p class="text-xs text-muted-foreground">{admin.email}</p>
                                            {#if admin.phone}
                                                <p class="text-xs text-muted-foreground">{admin.phone}</p>
                                            {/if}
                                            <AccountState
                                                account={admin}
                                                isBack={back.includes(admin.id)}
                                                onlink={(event) => askForLink(admin, event.currentTarget)}
                                            />
                                        </div>
                                    </div>
                                </td>
                                <td class="px-4 xl:px-6 py-4">
                                    <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300">
                                        {admin.role === 'admin' ? 'Administrateur' : 'Staff'}
                                    </span>
                                </td>
                                <td class="px-4 xl:px-6 py-4 whitespace-nowrap">
                                    <p class="text-sm text-muted-foreground">{formatDate(admin.createdAt)}</p>
                                </td>
                                <td class="px-4 xl:px-6 py-4">
                                    <AccountActions
                                        account={admin}
                                        list="admin"
                                        onedit={(from) => editor?.open(admin, from)}
                                        onlink={(from) => askForLink(admin, from)}
                                        ondeactivate={isSelf
                                            ? undefined
                                            : (from) => question?.ask(askDeactivate("admin", admin, () => loadAdmins(true)), from)}
                                    />
                                </td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
        </SlidingBox>
        <div class="space-y-3 lg:hidden">
            {#each working as admin (admin.id)}
            {@const isSelf = admin.id === currentUserId}
                <ValuesCard
                    title="{admin.firstName} {admin.lastName}{isSelf ? ' (vous)' : ''}"
                    level={3}
                    values={[
                        { name: "Rôle", value: admin.role === 'admin' ? 'Administrateur' : 'Staff' },
                        { name: "Créé le", value: formatDate(admin.createdAt) },
                    ]}
                >
                    {#snippet under()}
                        <p class="text-sm text-foreground-alt break-all">{admin.email}</p>
                        {#if admin.phone}
                            <p class="text-sm text-foreground-alt">{admin.phone}</p>
                        {/if}
                        <AccountState
                            account={admin}
                            isBack={back.includes(admin.id)}
                            onlink={(event) => askForLink(admin, event.currentTarget)}
                        />
                    {/snippet}
                    {#snippet actions()}
                        <AccountActions
                            card
                            account={admin}
                            list="admin"
                            onedit={(from) => editor?.open(admin, from)}
                            onlink={(from) => askForLink(admin, from)}
                            ondeactivate={isSelf
                            ? undefined
                            : (from) => question?.ask(askDeactivate("admin", admin, () => loadAdmins(true)), from)}
                        />
                    {/snippet}
                </ValuesCard>
            {/each}
        </div>
    {/if}
    {#if !loading && !unread}
        <DeactivatedAccounts accounts={deactivated} list="admin" onback={cameBack} />
    {/if}
</div>

<EditAccount bind:this={editor} list="admin" onsaved={() => loadAdmins(true)} />
<Question bind:this={question} />
