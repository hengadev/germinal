<script lang="ts">
    import { onMount } from 'svelte';
    import { Loader2, Plus, UserX } from "@lucide/svelte";
    import type { ActionData } from "./$types";
    import ListNotLoaded from "#lib/components/admin/ListNotLoaded.svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import { readList } from "#lib/utils/read-list.ts";
    import type { SleepingAccount, TeamAccount } from "#lib/utils/team-account.ts";
    import AccountLine from "./AccountLine.svelte";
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

</script>

<div class="space-y-6">
    <!-- Header -->
    <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
            <h2 class="text-2xl font-semibold">Comptes admin</h2>
            <p class="text-muted-foreground">Gérer les comptes et accès du back-office</p>
        </div>
        <button
            onclick={() => (showCreateForm = true)}
            class="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-background transition-colors hover:bg-foreground/85 max-sm:w-11 max-sm:px-0"
        >
            <Plus size={18} aria-hidden="true" />
            <span class="whitespace-nowrap max-sm:sr-only">Ajouter un compte admin</span>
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
        <div class="rounded-[1.625rem] bg-muted p-8 text-center">
            <Loader2 size={32} class="animate-spin mx-auto text-muted-foreground" />
            <p class="text-muted-foreground mt-4">Chargement des comptes admin...</p>
        </div>
    {:else if unread}
        <div class="rounded-[1.625rem] bg-muted p-8">
            <ListNotLoaded text="Les comptes admin n’ont pas pu être chargés." retry={() => loadAdmins(true)} class="justify-center" />
        </div>
    {:else if working.length === 0}
        <div class="rounded-[1.625rem] bg-muted p-8 text-center">
            <UserX size={40} strokeWidth={1.5} class="mx-auto text-muted-foreground mb-4" />
            <h3 class="text-lg font-semibold text-foreground mb-2">Aucun compte admin</h3>
            <p class="text-muted-foreground mb-4">
                Créez des comptes admin pour donner accès au back-office à d'autres membres de l'équipe.
            </p>
            <button
                onclick={() => (showCreateForm = true)}
                class="inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground px-5 py-2 text-background transition-colors hover:opacity-90"
            >
                <Plus size={18} />
                <span>Ajouter le premier compte admin</span>
            </button>
        </div>
    {:else}
        <div class="table-frame">
        <div class="table-head lg:grid-cols-[2.5rem_minmax(0,1fr)_16rem_2.75rem] lg:gap-x-5" aria-hidden="true">
            <span></span>
            <span>Nom</span>
            <span>Rôle</span>
            <span></span>
        </div>
        <ul aria-label="Administrateurs">
            {#each working as admin (admin.id)}
                {@const isSelf = admin.id === currentUserId}
                <AccountLine
                    account={admin}
                    list="admin"
                    {isSelf}
                    isBack={back.includes(admin.id)}
                    onedit={(from) => editor?.open(admin, from)}
                    onlink={(from) => askForLink(admin, from)}
                    ondeactivate={isSelf
                        ? undefined
                        : (from) => question?.ask(askDeactivate("admin", admin, () => loadAdmins(true)), from)}
                />
            {/each}
        </ul>
        </div>
    {/if}
    {#if !loading && !unread}
        <DeactivatedAccounts accounts={deactivated} list="admin" onback={cameBack} />
    {/if}
</div>

<EditAccount bind:this={editor} list="admin" onsaved={() => loadAdmins(true)} />
<Question bind:this={question} />
