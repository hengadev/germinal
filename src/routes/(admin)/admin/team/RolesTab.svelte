<script lang="ts">
    import { tick } from "svelte";
    import { enhance } from "$app/forms";
    import { Plus, Archive, ArchiveRestore, Trash2, Pencil, X, CheckCircle2 } from "@lucide/svelte";
    import type { ActionData } from "./$types";
    import { getToastContext } from "#lib/components/toast/state.svelte.ts";
    import FieldRefusal from "#lib/components/admin/FieldRefusal.svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import RowActions from "#lib/components/admin/RowActions.svelte";
    import type { RowActionItem } from "#lib/components/admin/row-actions.ts";
    import SendButton from "#lib/components/admin/SendButton.svelte";
    import SendProblem from "#lib/components/admin/SendProblem.svelte";
    import { isAdrift, takeInRow } from "#lib/actions/focus-back.ts";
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
        if (isAdrift()) takeInRow(opener);
    }

    // Closes the open form once the server has accepted it.
    const accepted = ({ success }: { success?: string }) => {
        toast.success(success ?? 'Rôle enregistré');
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

    const removal = (role: StaffRoleRow): RowActionItem[] =>
        // One already used stays: what it was given to still says its name.
        role.assignmentCount === 0
            ? [{ label: 'Supprimer', said: `Supprimer le rôle ${role.name}`, icon: Trash2, danger: true, run: (from) => askDelete(role, from) }]
            : [];

    function actionsOf(role: StaffRoleRow): RowActionItem[] {
        const archive = { label: 'Archiver', said: `Archiver le rôle ${role.name}`, icon: Archive };
        return [
            {
                label: 'Modifier',
                said: `Modifier le rôle ${role.name}`,
                icon: Pencil,
                expanded: editingId === role.id,
                run: (from) => startEdit(role, from),
            },
            role.assignmentCount === 0
                ? { ...archive, post: { action: '?/archiveStaffRole', fields: { id: role.id }, doing: 'Enregistrement…', saved: 'Rôle mis à jour' } }
                : { ...archive, run: (from) => askArchive(role, from) },
            ...removal(role),
        ];
    }

    const archivedActionsOf = (role: StaffRoleRow): RowActionItem[] => [
        {
            label: 'Restaurer',
            said: `Restaurer le rôle ${role.name}`,
            icon: ArchiveRestore,
            post: { action: '?/restoreStaffRole', fields: { id: role.id }, doing: 'Enregistrement…', saved: 'Rôle mis à jour' },
        },
        ...removal(role),
    ];
</script>

{#snippet editForm(role: StaffRoleRow)}
    <form method="POST" action="?/updateStaffRole" use:enhance={edit.enhance} class="space-y-4 p-4 sm:p-6">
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
    <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
            <h2 class="text-lg font-semibold text-foreground mb-1">Rôles du Staff</h2>
            <p class="text-sm text-muted-foreground">
                Un rôle dit ce qu’une personne peut faire. On le choisit en l’ajoutant à un événement.
            </p>
        </div>
        <button
            onclick={(event) => { opener = event.currentTarget; showCreateForm = !showCreateForm; editingId = null; create.clear(); }}
            class="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-background transition-colors hover:bg-foreground/85 max-sm:w-11 max-sm:px-0"
        >
            <Plus size={18} aria-hidden="true" />
            <span class="whitespace-nowrap max-sm:sr-only">Nouveau rôle</span>
        </button>
    </div>

    {#if showCreateForm}
        <form
            method="POST"
            action="?/createStaffRole"
            use:enhance={create.enhance}
            class="space-y-4 rounded-[1.625rem] bg-muted p-5 sm:p-6"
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

    <!-- One line a role, the same at every width: its name over how much it is used, what it
         allows, then the ⋮. Its form opens under its line. -->
    <div class="table-frame">
    <div class="table-head lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_2.75rem] lg:gap-x-5" aria-hidden="true">
        <span>Rôle</span>
        <span>Permissions</span>
        <span></span>
    </div>
    <ul aria-label="Rôles">
        {#each activeRoles as role (role.id)}
            <li>
                <div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_2.75rem] lg:gap-x-5">
                    <div class="min-w-0">
                        <p class="text-[1.0625rem] leading-snug font-medium break-words text-foreground">{role.name}</p>
                        <p class="text-[0.9rem] leading-snug text-muted-foreground">{usage(role)}</p>
                    </div>
                    <p class="col-start-1 text-[0.9rem] leading-snug text-muted-foreground max-lg:pt-1 lg:col-start-2 lg:row-start-1 lg:text-[0.9375rem]">
                        {#each role.permissions as perm (perm)}
                            <!-- A space after each: a line breaks between two permissions, never inside one. -->
                            <span class="note whitespace-nowrap">{STAFF_PERMISSION_LABELS_FR[perm as StaffPermission] ?? perm}</span>{' '}
                        {:else}
                            Aucune permission
                        {/each}
                    </p>
                    <div class="col-start-2 row-start-1 -mr-2 self-start lg:col-start-3">
                        <RowActions name={role.name} list="roles" actions={actionsOf(role)} />
                    </div>
                </div>
                {#if editingId === role.id}
                    <div class="mb-3 rounded-[1.375rem] bg-muted">
                        {@render editForm(role)}
                    </div>
                {/if}
            </li>
        {:else}
            <li class="py-8 text-center text-sm text-muted-foreground">
                Aucun rôle actif. Créez-en un ou restaurez un rôle archivé.
            </li>
        {/each}
    </ul>
    </div>

    {#if archivedRoles.length > 0}
        <div>
            <h3 class="text-md font-semibold mb-3">Rôles archivés</h3>
            <div class="divide-y divide-foreground/10 rounded-[1.375rem] bg-muted">
                {#each archivedRoles as role (role.id)}
                    <div class="flex items-center justify-between gap-3 px-4 py-2.5 lg:px-5">
                        <div class="min-w-0">
                            <p class="text-[1.0625rem] leading-snug font-medium break-words text-muted-foreground">{role.name}</p>
                            <p class="text-[0.9rem] leading-snug text-muted-foreground">{usage(role)}</p>
                        </div>
                        <RowActions
                            name={role.name}
                            list="roles-archived"
                            actions={archivedActionsOf(role)}
                        />
                    </div>
                {/each}
            </div>
        </div>
    {/if}
</div>

<Question bind:this={question} />

<style>
    /* A dot between two things a role allows. */
    .note:not(:last-child)::after {
        content: '·';
        margin-inline: 0.45em 0.2em;
        color: var(--muted-foreground);
    }
</style>
