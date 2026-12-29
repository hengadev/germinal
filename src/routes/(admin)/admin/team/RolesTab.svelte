<script lang="ts">
    import { tick } from "svelte";
    import { enhance } from "$app/forms";
    import { Plus, Archive, ArchiveRestore, Trash2, Pencil, X, CheckCircle2 } from "@lucide/svelte";
    import type { ActionData } from "./$types";
    import { getToastContext } from "#lib/components/toast/state.svelte.ts";
    import FieldRefusal from "#lib/components/admin/FieldRefusal.svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import RowAction from "#lib/components/admin/RowAction.svelte";
    import SendButton from "#lib/components/admin/SendButton.svelte";
    import SendProblem from "#lib/components/admin/SendProblem.svelte";
    import SlidingBox from "#lib/components/admin/SlidingBox.svelte";
    import ValuesCard from "#lib/components/admin/ValuesCard.svelte";
    import { wideScreen } from "#lib/utils/wide-screen.svelte.ts";
    import { isAdrift, take } from "#lib/actions/focus-back.ts";
    import { sending } from "#lib/utils/sending.svelte.ts";
    import PermissionList from "#lib/components/admin/PermissionList.svelte";
    import { STAFF_PERMISSION_LABELS_FR, type StaffPermission } from "#lib/staff/permissions.ts";

    interface Props {
        form?: ActionData;
        roles: StaffRoleRow[];
    }

    interface StaffRoleRow {
        id: string;
        name: string;
        permissions: string[];
        archivedAt: Date | null;
        assignmentCount: number;
        peopleCount: number;
    }

    let { form, roles }: Props = $props();

    const toast = getToastContext();
    // The form of a role is under its row, or under its card: one of the two is drawn.
    const wide = wideScreen();

    const activeRoles = $derived(roles.filter((r) => !r.archivedAt));
    const archivedRoles = $derived(roles.filter((r) => r.archivedAt));

    let showCreateForm = $state(false);
    let newName = $state('');
    let newPermissions = $state<string[]>([]);
    let editingId = $state<string | null>(null);
    let editName = $state('');
    let editPermissions = $state<string[]>([]);

    let opener: HTMLElement | null = null;

    // The button pressed leaves with its form: the keyboard goes back to the one that opened it.
    async function close() {
        showCreateForm = false;
        newName = '';
        newPermissions = [];
        editingId = null;
        await tick();
        if (isAdrift()) take(opener);
    }

    // Closes the open form once the server has accepted it.
    const accepted = ({ success }: { success?: string }) => {
        toast.success('Succès', success ?? 'Rôle enregistré');
        return close();
    };
    const create = sending({ says: 'once', reset: false, after: accepted });
    const edit = sending({ says: 'text', reset: false, after: accepted });

    let question = $state<Question>();

    const askDelete = (role: StaffRoleRow, from: EventTarget | null) =>
        question?.ask(
            {
                title: `Supprimer le rôle « ${role.name} » ?`,
                text: 'Ses permissions sont effacées avec lui. Cette suppression est définitive.',
                confirm: 'Supprimer le rôle',
                doing: 'Suppression…',
                action: '?/deleteStaffRole',
                fields: { id: role.id },
                saved: 'Rôle mis à jour',
            },
            from,
        );

    const usage = ({ assignmentCount }: StaffRoleRow) =>
        assignmentCount === 0 ? 'Jamais utilisé' : `Utilisé ${assignmentCount} fois`;

    // Whoever holds an archived role keeps it: only the pickers leave it out.
    const askArchive = (role: StaffRoleRow, from: EventTarget | null) =>
        question?.ask(
            {
                title: `Archiver le rôle « ${role.name} » ?`,
                text: `${role.name} est utilisé ${role.assignmentCount} fois. ${
                    role.peopleCount === 1 ? 'Cette personne garde ses accès' : 'Ces personnes gardent leurs accès'
                } ; le rôle ne sera plus proposé.`,
                confirm: 'Archiver le rôle',
                doing: 'Enregistrement…',
                action: '?/archiveStaffRole',
                fields: { id: role.id },
                saved: 'Rôle mis à jour',
                plain: true,
            },
            from,
        );

    function startEdit(role: StaffRoleRow, from: HTMLElement) {
        // Asked again for the open form: what was ticked there stays.
        if (editingId === role.id) return;
        opener = from;
        edit.clear();
        editingId = role.id;
        editName = role.name;
        editPermissions = [...role.permissions];
    }
</script>

{#snippet permissionBadges(role: StaffRoleRow)}
    <div class="flex flex-wrap gap-1">
        {#if role.permissions.length === 0}
            <span class="text-sm text-muted-foreground">Aucune permission</span>
        {:else}
            {#each role.permissions as perm (perm)}
                <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary">
                    {STAFF_PERMISSION_LABELS_FR[perm as StaffPermission] ?? perm}
                </span>
            {/each}
        {/if}
    </div>
{/snippet}

<!-- Pictures at the end of a row, words on a card. -->
{#snippet roleActions(role: StaffRoleRow, written = false)}
    {@const look = `inline-flex items-center justify-center min-h-11 rounded-lg transition-colors ${written ? "border border-border-input px-3 text-sm font-medium" : "min-w-9 p-2"}`}
    {@const plain = `${look} text-foreground hover:bg-muted`}
    <div class="flex items-center justify-end {written ? 'flex-wrap gap-2' : 'gap-1'}">
        <button
            type="button"
            onclick={(event) => startEdit(role, event.currentTarget)}
            class={plain}
            title="Modifier" aria-label="Modifier le rôle"
            aria-expanded={editingId === role.id}
        >
            {#if written}Modifier{:else}<Pencil size={16} />{/if}
        </button>
        {#if role.assignmentCount === 0}
            <RowAction
                action="?/archiveStaffRole"
                fields={{ id: role.id }}
                doing="Enregistrement…"
                saved="Rôle mis à jour"
                iconOnly={!written}
                class={plain}
                title="Archiver"
                aria-label="Archiver le rôle"
            >
                {#if written}Archiver{:else}<Archive size={16} />{/if}
            </RowAction>
        {:else}
            <button
                type="button"
                data-asks="archive-role"
                onclick={(event) => askArchive(role, event.currentTarget)}
                class={plain}
                title="Archiver"
                aria-label="Archiver le rôle"
            >
                {#if written}Archiver{:else}<Archive size={16} />{/if}
            </button>
        {/if}
        {#if role.assignmentCount === 0}
            <button
                type="button"
                data-asks="delete-role"
                onclick={(event) => askDelete(role, event.currentTarget)}
                class="{look} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
                title="Supprimer"
                aria-label="Supprimer le rôle"
            >
                {#if written}Supprimer{:else}<Trash2 size={16} />{/if}
            </button>
        {/if}
    </div>
{/snippet}

{#snippet editForm(role: StaffRoleRow, place: string)}
    <form method="POST" action="?/updateStaffRole" use:enhance={edit.enhance} class="space-y-4 p-4 sm:p-6 {place}">
        <input type="hidden" name="id" value={role.id} />
        <div>
            <label for="edit-role-name-{role.id}" class="block text-sm font-medium text-foreground mb-2">Nom du rôle</label>
            <input
                id="edit-role-name-{role.id}"
                name="name"
                type="text"
                bind:value={editName}
                class="w-full min-h-11 px-3 py-2 border border-border-input rounded-lg"
            />
            <FieldRefusal send={edit} name="name" of="edit-role-name-{role.id}" />
        </div>
        <PermissionList bind:chosen={editPermissions} name="permissions" />
        {#if role.peopleCount > 0}
            <p class="text-sm text-foreground">
                {role.peopleCount === 1
                    ? 'S’applique tout de suite à la personne qui a ce rôle.'
                    : `S’applique tout de suite aux ${role.peopleCount} personnes qui ont ce rôle.`}
            </p>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
            <SendButton busy={edit.busy} doing="Enregistrement…" class="inline-flex min-h-11 items-center gap-2 px-3 py-1.5 bg-foreground text-background rounded-lg text-sm hover:opacity-90">
                <CheckCircle2 size={14} />
                <span>Enregistrer</span>
            </SendButton>
            <button type="button" onclick={close} class="inline-flex min-h-11 items-center gap-2 px-3 py-1.5 border border-border-input text-foreground rounded-lg text-sm hover:bg-muted">
                <X size={14} />
                <span>Annuler</span>
            </button>
        </div>
        <SendProblem problem={edit.problem} place="-mt-2 -mb-4 min-h-15 sm:min-h-10" />
    </form>
{/snippet}

<div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
            <h2 class="text-lg font-semibold text-foreground mb-1">Rôles du staff</h2>
            <p class="text-sm text-muted-foreground">
                Chaque rôle est un ensemble de permissions. Il est utilisé une fois par personne et par
                événement, passé ou à venir.
            </p>
        </div>
        <button
            onclick={(event) => { opener = event.currentTarget; showCreateForm = !showCreateForm; editingId = null; create.clear(); }}
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
        >
            <Plus size={18} />
            <span>Nouveau rôle</span>
        </button>
    </div>

    {#if showCreateForm}
        <form
            method="POST"
            action="?/createStaffRole"
            use:enhance={create.enhance}
            class="bg-background border border-border-card rounded-lg p-6 space-y-4"
        >
            <h3 class="text-md font-semibold">Créer un rôle</h3>
            <div>
                <label for="new-role-name" class="block text-sm font-medium text-foreground mb-2">Nom</label>
                <input
                    id="new-role-name"
                    name="name"
                    type="text"
                    bind:value={newName}
                    required
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <FieldRefusal send={create} name="name" of="new-role-name" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
            </div>
            <div>
                <span class="block text-sm font-medium text-foreground mb-2">Permissions</span>
                <PermissionList bind:chosen={newPermissions} name="permissions" />
            </div>
            <div class="flex items-center gap-3">
                <SendButton busy={create.busy} doing="Création…" class="inline-flex min-h-11 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors">
                    <CheckCircle2 size={16} />
                    <span>Créer</span>
                </SendButton>
                <button
                    type="button"
                    onclick={close}
                    class="inline-flex min-h-11 items-center gap-2 px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors"
                >
                    <X size={16} />
                    <span>Annuler</span>
                </button>
            </div>
            <SendProblem problem={create.problem} place="-mt-2 -mb-4 min-h-15 sm:min-h-10" />
        </form>
    {/if}

    {#if wide.current !== false}
    <!-- `@container`: the width of what is seen, for the form under a row. -->
    <SlidingBox label="Rôles" class="hidden lg:block bg-background border border-border-card rounded-lg" scrollerClass="@container">
        <table class="w-full">
            <thead class="bg-muted border-b border-border-card">
                <tr>
                    <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">Rôle</th>
                    <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">Permissions</th>
                    <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">Utilisation</th>
                    <th class="px-4 xl:px-6 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">Actions</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-border-card">
                {#each activeRoles as role (role.id)}
                    <tr class="hover:bg-muted/50 transition-colors">
                        <td class="px-4 xl:px-6 py-4 text-sm font-medium text-foreground align-top">{role.name}</td>
                        <td class="px-4 xl:px-6 py-4 align-top">
                            {@render permissionBadges(role)}
                        </td>
                        <td class="px-4 xl:px-6 py-4 text-sm text-foreground-alt whitespace-nowrap align-top">{usage(role)}</td>
                        <td class="px-4 xl:px-6 py-4 align-top">
                            {@render roleActions(role)}
                        </td>
                    </tr>
                    {#if editingId === role.id && wide.current}
                        <tr class="bg-muted/30">
                            <td colspan="4" class="p-0">
                                {@render editForm(role, "sticky left-0 w-[100cqw]")}
                            </td>
                        </tr>
                    {/if}
                {:else}
                    <tr>
                        <td colspan="4" class="px-6 py-8 text-center text-sm text-muted-foreground">
                            Aucun rôle actif. Créez-en un ou restaurez un rôle archivé.
                        </td>
                    </tr>
                {/each}
            </tbody>
        </table>
    </SlidingBox>
    {/if}
    {#if wide.current !== true}
        <div class="space-y-3 lg:hidden">
            {#each activeRoles as role (role.id)}
                <div>
                    {#snippet permissions()}
                        {@render permissionBadges(role)}
                    {/snippet}
                    <ValuesCard
                        title={role.name}
                        level={3}
                        values={[
                            { name: "Permissions", value: permissions, wide: true },
                            { name: "Utilisation", value: usage(role), wide: true },
                        ]}
                    >
                        {#snippet actions()}
                            {@render roleActions(role, true)}
                        {/snippet}
                    </ValuesCard>
                    {#if editingId === role.id && wide.current === false}
                        <div class="mt-1 rounded-lg border border-border-card bg-muted/30">
                            {@render editForm(role, "")}
                        </div>
                    {/if}
                </div>
            {:else}
                <p class="rounded-lg border border-border-card bg-background p-4 text-center text-sm text-muted-foreground">
                    Aucun rôle actif. Créez-en un ou restaurez un rôle archivé.
                </p>
            {/each}
        </div>
    {/if}

    {#if archivedRoles.length > 0}
        <div>
            <h3 class="text-md font-semibold mb-3">Rôles archivés</h3>
            <div class="bg-background border border-border-card rounded-lg divide-y divide-border-card">
                {#each archivedRoles as role (role.id)}
                    <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-4 xl:px-6">
                        <div>
                            <p class="text-sm font-medium text-muted-foreground">{role.name}</p>
                            <p class="text-xs text-foreground-alt">{usage(role)}</p>
                        </div>
                        <div class="flex flex-wrap items-center gap-2 lg:gap-1">
                            <RowAction
                                action="?/restoreStaffRole"
                                fields={{ id: role.id }}
                                doing="Enregistrement…"
                                saved="Rôle mis à jour"
                                class="inline-flex items-center justify-center min-h-11 rounded-lg transition-colors border border-border-input px-3 text-sm font-medium lg:min-w-9 lg:border-0 lg:p-2 text-foreground hover:bg-muted"
                                title="Restaurer"
                                aria-label="Restaurer le rôle"
                            >
                                <ArchiveRestore size={16} class="hidden lg:block" />
                                <span class="lg:sr-only">Restaurer</span>
                            </RowAction>
                            {#if role.assignmentCount === 0}
                                <button
                                    type="button"
                                    data-asks="delete-role"
                                    onclick={(event) => askDelete(role, event.currentTarget)}
                                    class="inline-flex items-center justify-center min-h-11 rounded-lg transition-colors border border-border-input px-3 text-sm font-medium lg:min-w-9 lg:border-0 lg:p-2 text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
                                    title="Supprimer"
                                    aria-label="Supprimer le rôle"
                                >
                                    <Trash2 size={16} class="hidden lg:block" />
                                    <span class="lg:sr-only">Supprimer</span>
                                </button>
                            {/if}
                        </div>
                    </div>
                {/each}
            </div>
        </div>
    {/if}
</div>

<Question bind:this={question} />
