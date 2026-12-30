<script lang="ts">
    import { onMount } from 'svelte';
    import { Loader2, Plus, UserX } from "@lucide/svelte";
    import type { ActionData } from "./$types";
    import ListNotLoaded from "#lib/components/admin/ListNotLoaded.svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import { readList, STAFF_NOT_LOADED } from "#lib/utils/read-list.ts";
    import type { SleepingAccount, TeamAccount } from "#lib/utils/team-account.ts";
    import AccountLine from "./AccountLine.svelte";
    import DeactivatedAccounts from "./DeactivatedAccounts.svelte";
    import EditAccount from "./EditAccount.svelte";
    import NewAccount from "./NewAccount.svelte";
    import { askDeactivate, askLink, askReactivate, listToComeBackTo, routeOf } from "./team-asks.ts";

    interface Props {
        form?: ActionData;
        /** Text messages can leave: without them, an invitation only goes by email. */
        textMessages: boolean;
        /** An account that has just been reactivated belongs to the other tab. */
        onelsewhere?: (id: string) => void;
    }

    let { textMessages, onelsewhere }: Props = $props();

    let staffList = $state<TeamAccount[]>([]);
    const working = $derived(staffList.filter((account) => !account.deactivatedAt));
    const deactivated = $derived(staffList.filter((account) => account.deactivatedAt));
    /** Reactivated since the page is open. */
    let back = $state<string[]>([]);
    let loading = $state(true);
    /** Nothing is known of the accounts: not the same as none. */
    let unread = $state(false);
    let showCreateForm = $state(false);

    async function loadStaff(quiet = false) {
        if (!quiet) loading = true;
        const accounts = await readList<TeamAccount[]>(routeOf("staff"));
        if (accounts) staffList = accounts;
        unread = !accounts;
        loading = false;
    }

    onMount(() => {
        loadStaff();
    });

    /** An account of this list is back, from here or from the other tab. */
    export function welcomeBack(id: string) {
        back.push(id);
        return loadStaff(true);
    }

    /** Someone who was in the other list comes back there. */
    const cameBack = (account: SleepingAccount) =>
        listToComeBackTo(account) === "staff" ? welcomeBack(account.id) : (onelsewhere?.(account.id), loadStaff(true));

    let question = $state<Question>();
    let editor = $state<EditAccount>();

    const askForLink = (account: TeamAccount, from: EventTarget | null) =>
        question?.ask(
            askLink("staff", account, () => {
                // Not the whole list again: only this line has changed.
                if (account.invitation) account.invitation = "waiting";
            }),
            from,
        );

    /** The address of the new account belongs to a deactivated one. */
    const askForReturn = (account: SleepingAccount, text: string, from: EventTarget | null) =>
        question?.ask(
            askReactivate("staff", account, text, () => {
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
            <h2 class="text-2xl font-semibold">Membres du Staff</h2>
            <p class="text-muted-foreground">Gérer les comptes et accès du Staff</p>
        </div>
        <button
            onclick={() => (showCreateForm = true)}
            class="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-background transition-colors hover:bg-foreground/85 max-sm:w-11 max-sm:px-0"
        >
            <Plus size={18} aria-hidden="true" />
            <span class="whitespace-nowrap max-sm:sr-only">Ajouter un membre du Staff</span>
        </button>
    </div>

    <!-- Create Staff Form -->
    {#if showCreateForm}
        <NewAccount
            list="staff"
            {textMessages}
            oncancel={() => (showCreateForm = false)}
            oncreated={() => {
                showCreateForm = false;
                return loadStaff(true);
            }}
            onsleeping={askForReturn}
        />
    {/if}

    <!-- Staff List -->
    {#if loading}
        <div class="rounded-[1.625rem] bg-muted p-8 text-center">
            <Loader2 size={32} class="animate-spin mx-auto text-muted-foreground" />
            <p class="text-muted-foreground mt-4">Chargement du Staff...</p>
        </div>
    {:else if unread}
        <div class="rounded-[1.625rem] bg-muted p-8">
            <ListNotLoaded text={STAFF_NOT_LOADED} retry={() => loadStaff(true)} class="justify-center" />
        </div>
    {:else if working.length === 0}
        <div class="rounded-[1.625rem] bg-muted p-8 text-center">
            <UserX size={40} strokeWidth={1.5} class="mx-auto text-muted-foreground mb-4" />
            <h3 class="text-lg font-semibold text-foreground mb-2">Aucun membre du Staff</h3>
            <p class="text-muted-foreground mb-4">
                Créez des comptes Staff pour donner accès au portail Staff aux membres de l'équipe.
            </p>
            <button
                onclick={() => (showCreateForm = true)}
                class="inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground px-5 py-2 text-background transition-colors hover:opacity-90"
            >
                <Plus size={18} />
                <span>Ajouter le premier membre du Staff</span>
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
        <ul aria-label="Staff">
            {#each working as staff (staff.id)}
                <AccountLine
                    account={staff}
                    list="staff"
                    isBack={back.includes(staff.id)}
                    onedit={(from) => editor?.open(staff, from)}
                    onlink={(from) => askForLink(staff, from)}
                    ondeactivate={(from) => question?.ask(askDeactivate("staff", staff, () => loadStaff(true)), from)}
                />
            {/each}
        </ul>
        </div>
    {/if}
    {#if !loading && !unread}
        <DeactivatedAccounts accounts={deactivated} list="staff" onback={cameBack} />
    {/if}
</div>

<EditAccount bind:this={editor} list="staff" onsaved={() => loadStaff(true)} />
<Question bind:this={question} />
