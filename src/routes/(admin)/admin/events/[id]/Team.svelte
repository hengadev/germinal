<script lang="ts">
	import { PARIS, shortDate } from '#lib/utils/french-dates.ts';
    import { onMount, tick } from 'svelte';
    import {
        Plus,
        UserMinus,
        Loader2,
        CheckCircle2,
        X,
        SlidersHorizontal,
    } from "@lucide/svelte";
    import type { PageData, ActionData } from "./$types";
    import type { EventStaffWithUser as EventStaff } from "#lib/server/services/event-staff.ts";
    import ListNotLoaded from "#lib/components/admin/ListNotLoaded.svelte";
    import Question from "#lib/components/admin/Question.svelte";
    import SendButton from "#lib/components/admin/SendButton.svelte";
    import SendProblem from "#lib/components/admin/SendProblem.svelte";
    import SlidingBox from "#lib/components/admin/SlidingBox.svelte";
    import ValuesCard from "#lib/components/admin/ValuesCard.svelte";
    import { wideScreen } from "#lib/utils/wide-screen.svelte.ts";
    import { readList, ROLES_NOT_LOADED, STAFF_NOT_LOADED } from "#lib/utils/read-list.ts";
    import { isAdrift, take } from "#lib/actions/focus-back.ts";
    import { sending } from "#lib/utils/sending.svelte.ts";
    import { getToastContext } from "#lib/components/toast/state.svelte.ts";
    import TellPerson, { whatWasSent } from "./TellPerson.svelte";
    import PermissionList from "#lib/components/admin/PermissionList.svelte";
    import { effectivePermissions } from "#lib/staff/access.ts";
    import {
        STAFF_PERMISSIONS,
        STAFF_PERMISSION_LABELS_FR,
        withImpliedPermissions,
        type StaffPermission,
    } from "#lib/staff/permissions.ts";

    interface Props {
        data: PageData;
        form?: ActionData;
        /** Read by « Tâches » too. */
        eventStaff: EventStaff[];
    }

    let { data, form, eventStaff = $bindable() }: Props = $props();

    const toast = getToastContext();
    // A list to choose in and permissions to tick: table or cards, never both.
    const wide = wideScreen();

    interface StaffRole {
        id: string;
        name: string;
        permissions: StaffPermission[];
    }

    interface StaffMember {
        id: string;
        email: string;
        firstName: string;
        lastName: string;
        phone: string | null;
        role: string;
    }

    let allStaff = $state<StaffMember[]>([]);
    let staffRoles = $state<StaffRole[]>([]);
    let loading = $state(true);
    let showAddForm = $state(false);

    let selectedStaffId = $state('');
    let selectedRoleId = $state('');
    let notify = $state(true);

    const selectedStaff = $derived(allStaff.find((s) => s.id === selectedStaffId));

    function closeAddForm() {
        showAddForm = false;
        assign.clear();
        selectedStaffId = '';
        selectedRoleId = '';
        notify = true;
    }

    /** Nothing is known of these lists: not the same as nobody. */
    let unread = $state({ team: false, staff: false, roles: false });

    async function loadData(quiet = false) {
        if (!quiet) loading = true;
        const [team, staff, roles] = await Promise.all([
            readList<EventStaff[]>(staffUrl),
            readList<StaffMember[]>('/api/admin/staff'),
            // The non-archived Staff Roles, for the picker
            readList<StaffRole[]>('/api/admin/staff-roles?assignable=1'),
        ]);
        if (team) eventStaff = team;
        if (staff) allStaff = staff;
        if (roles) staffRoles = roles;
        if (team || !quiet) unread.team = !team;
        if (staff || !quiet) unread.staff = !staff;
        if (roles || !quiet) unread.roles = !roles;
        loading = false;
    }

    const staffUrl = $derived(`/api/admin/events/${data.event.id}/staff`);
    const withBody = (method: string, body: unknown): RequestInit => ({
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    // Whoever is assigned is told.
    const assign = sending({ says: 'once' });
    const adjust = sending({ says: 'button' });
    /** What is done from a line of the list. */
    const row = sending({ says: 'button', toast });
    const processing = $derived(assign.busy || adjust.busy || row.busy);

    onMount(() => {
        loadData();
    });

    /** Someone comes back to the page: the list as it is now, without a word. */
    export const reload = () => loadData(true);

    async function assignStaff() {
        const person = selectedStaff;
        if (!person) {
            toast.error('Erreur', 'Veuillez sélectionner un membre du staff');
            return;
        }
        if (!selectedRoleId) {
            toast.error('Erreur', 'Veuillez sélectionner un rôle');
            return;
        }

        const init = withBody('POST', { userId: person.id, staffRoleId: selectedRoleId, notify });
        await assign.request(staffUrl, init, async () => {
            toast.success('Équipe mise à jour', whatWasSent(person, data.textMessages, notify));
            closeAddForm();
            await loadData();
        });
    }

    async function changeRole(staff: EventStaff, list: HTMLSelectElement) {
        const init = withBody('PATCH', { userId: staff.userId, staffRoleId: list.value });
        let done = false;
        await row.request(staffUrl, init, async () => {
            done = true;
            toast.success('Succès', 'Rôle mis à jour');
            await loadData();
        });
        // Not done: the list shows the role that they still have.
        if (!done) list.value = staff.staffRole.id;
    }

    // Permission adjustments (issue 014): which Assignment's checklist is
    // open and its ticked set — the Staff Role plus grants, minus
    // withdrawals (effective before the dependency closure).
    let adjustingUserId = $state<string | null>(null);
    let adjustPermissions = $state<StaffPermission[]>([]);

    function startAdjust(staff: EventStaff) {
        if (adjustingUserId === staff.userId) {
            adjustingUserId = null;
            return;
        }
        const ticked = new Set<StaffPermission>([
            ...staff.staffRole.permissions,
            ...staff.grantedPermissions,
        ]);
        for (const p of staff.withdrawnPermissions) ticked.delete(p);
        adjustingUserId = staff.userId;
        adjust.clear();
        adjustPermissions = STAFF_PERMISSIONS.filter((p) => ticked.has(p));
    }

    // What the person will have that the role does not give, and the reverse: a role
    // edit or an implied permission can make a stored adjustment change nothing.
    function shownAdjustments(staff: EventStaff) {
        const role = new Set(staff.staffRole.permissions);
        const effective = effectivePermissions({
            kind: 'assignment',
            rolePermissions: role,
            granted: staff.grantedPermissions,
            withdrawn: staff.withdrawnPermissions,
        });
        return {
            granted: effective.filter((p) => !role.has(p)),
            withdrawn: STAFF_PERMISSIONS.filter((p) => role.has(p) && !effective.includes(p)),
        };
    }

    // The button pressed leaves with the permissions: the keyboard goes back to « Ajuster ».
    async function closeAdjust() {
        const id = adjustingUserId;
        adjustingUserId = null;
        await tick();
        if (isAdrift()) take(document.querySelector(`[data-adjust="${id}"]`));
    }

    async function saveAdjust(userId: string) {
        const init = withBody('PATCH', { userId, permissions: withImpliedPermissions(adjustPermissions) });
        let done = false;
        await adjust.request(staffUrl, init, async () => {
            done = true;
            toast.success('Succès', 'Permissions ajustées');
            // Quietly: the list stays on screen while it is read again.
            await loadData(true);
        });
        // After the answer: « Ajuster » is switched off until then.
        if (done) await closeAdjust();
    }

    let question = $state<Question>();

    const removeStaff = ({ userId, user }: EventStaff, from: EventTarget | null) =>
        question?.ask(
            {
                title: `Retirer ${user.firstName} ${user.lastName} de cet événement ?`,
                text: 'Les permissions ajustées pour cet événement sont perdues : cela ne s’annule pas.',
                confirm: 'Retirer du staff',
                doing: 'Suppression…',
                request: [`${staffUrl}/${userId}`, { method: 'DELETE' }],
                saved: 'Staff retiré avec succès',
                done: () => loadData(true),
            },
            from,
        );

    function getAssignedStaffIds(): Set<string> {
        return new Set(eventStaff.map(s => s.userId));
    }

    const assignedStaffIds = $derived(getAssignedStaffIds());

    // Roles shown when changing an Assignment's role: the non-archived ones,
    // plus the Assignment's own role (it may be archived).
    function allRolesForChange(currentRoleId: string): StaffRole[] {
        if (staffRoles.some((r) => r.id === currentRoleId)) return staffRoles;
        const current = eventStaff.find((s) => s.staffRole.id === currentRoleId)?.staffRole;
        return current ? [current, ...staffRoles] : staffRoles;
    }
</script>

<!-- They keep their place in the team, and cannot sign in any more. -->
{#snippet switchedOff(staff: EventStaff)}
    {#if staff.user.role === 'user'}
        <span class="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">Compte désactivé</span>
    {/if}
{/snippet}

<!-- The role, and what was adjusted for this person. -->
{#snippet roleOf(staff: EventStaff, size: string)}
    <select
        aria-label="Rôle de {staff.user.firstName} {staff.user.lastName}"
        class="{size} border border-border-input rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        value={staff.staffRole.id}
        disabled={processing}
        onchange={(e) => changeRole(staff, e.currentTarget)}
    >
        {#each allRolesForChange(staff.staffRole.id) as role (role.id)}
            <option value={role.id}>{role.name}</option>
        {/each}
    </select>
    {@const adjustments = shownAdjustments(staff)}
    {#if adjustments.granted.length > 0 || adjustments.withdrawn.length > 0}
        <div class="flex flex-wrap gap-1 mt-1">
            {#each adjustments.granted as perm (perm)}
                <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary">
                    + {STAFF_PERMISSION_LABELS_FR[perm]}
                </span>
            {/each}
            {#each adjustments.withdrawn as perm (perm)}
                <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-muted text-muted-foreground">
                    &minus; {STAFF_PERMISSION_LABELS_FR[perm]}
                </span>
            {/each}
        </div>
    {/if}
{/snippet}

<!-- A picture at the end of a row, words on a card. -->
{#snippet staffActions(staff: EventStaff, written = false)}
    <div class="flex items-center justify-end {written ? 'flex-wrap gap-2' : 'gap-1'}">
        <button
            type="button"
            data-adjust={staff.userId}
            onclick={() => startAdjust(staff)}
            class="inline-flex items-center gap-1.5 text-sm text-foreground hover:bg-muted rounded-lg transition-colors {written ? 'min-h-11 border border-border-input px-3 font-medium' : 'px-2 py-1.5'}"
            aria-label="Ajuster les permissions de {staff.user.firstName} {staff.user.lastName}"
            aria-expanded={adjustingUserId === staff.userId}
            disabled={processing}
        >
            <SlidersHorizontal size={16} />
            <span>Ajuster</span>
        </button>
        <button
            type="button"
            data-asks="remove-staff"
            onclick={(event) => removeStaff(staff, event.currentTarget)}
            class="rounded-lg text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:cursor-not-allowed disabled:opacity-50 {written ? 'min-h-11 border border-border-input px-3 text-sm font-medium' : 'p-2'}"
            title="Retirer de l’événement"
            disabled={processing}
        >
            {#if written}Retirer de l’événement{:else}<UserMinus size={16} />{/if}
        </button>
    </div>
{/snippet}

{#snippet permissionsOf(staff: EventStaff)}
    <p class="text-sm font-medium text-foreground mb-2">
        Permissions de {staff.user.firstName} {staff.user.lastName}
    </p>
    <PermissionList bind:chosen={adjustPermissions} />
    <div class="flex flex-wrap items-center gap-2 mt-4">
        <SendButton
            type="button"
            busy={adjust.busy}
            disabled={processing}
            doing="Enregistrement…"
            onclick={() => saveAdjust(staff.userId)}
            class="inline-flex min-h-11 items-center gap-2 px-3 py-1.5 bg-foreground text-background rounded-lg text-sm hover:opacity-90 transition-colors"
        >
            <CheckCircle2 size={14} />
            <span>Enregistrer</span>
        </SendButton>
        <button
            onclick={closeAdjust}
            class="inline-flex min-h-11 items-center gap-2 px-3 py-1.5 border border-border-input text-foreground rounded-lg text-sm hover:bg-muted transition-colors"
            disabled={processing}
        >
            <X size={14} />
            <span>Annuler</span>
        </button>
    </div>
    <SendProblem problem={adjust.problem} />
{/snippet}

<div class="space-y-6">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
            <h2 class="text-lg font-semibold text-foreground mb-1">Équipe de l'événement</h2>
            <p class="text-sm text-muted-foreground">
                {#if unread.team}
                    &nbsp;
                {:else}
                    {eventStaff.length} membre{eventStaff.length !== 1 ? 's' : ''} du staff assigné{eventStaff.length !== 1 ? 's' : ''}
                {/if}
            </p>
        </div>
        <button
            onclick={() => showAddForm = !showAddForm}
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
            disabled={processing}
        >
            <Plus size={18} />
            <span>Assigner du staff</span>
        </button>
    </div>

    <!-- Add Staff Form -->
    {#if showAddForm}
        <div class="bg-background border border-border-card rounded-lg p-6">
            <h3 class="text-md font-semibold mb-4">Assigner un membre du staff</h3>

            <div class="space-y-4">
                <div>
                    <label for="staff-select" class="block text-sm font-medium text-foreground mb-2">
                        Membre du staff
                    </label>
                    {#if unread.staff}
                        <ListNotLoaded text={STAFF_NOT_LOADED} retry={() => loadData(true)} />
                    {:else}
                        <select
                            id="staff-select"
                            bind:value={selectedStaffId}
                            class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                            disabled={processing}
                        >
                            <option value="">Sélectionner un membre du staff...</option>
                            {#each allStaff.filter(s => !assignedStaffIds.has(s.id)) as staff}
                                <option value={staff.id}>{staff.firstName} {staff.lastName} ({staff.email})</option>
                            {/each}
                        </select>
                    {/if}
                </div>

                <div>
                    <label for="role-select" class="block text-sm font-medium text-foreground mb-2">
                        Rôle
                    </label>
                    {#if unread.roles}
                        <ListNotLoaded text={ROLES_NOT_LOADED} retry={() => loadData(true)} />
                    {:else}
                        <select
                            id="role-select"
                            bind:value={selectedRoleId}
                            class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                            disabled={processing}
                        >
                            <option value="">Sélectionner un rôle...</option>
                            {#each staffRoles as role (role.id)}
                                <option value={role.id}>{role.name}</option>
                            {/each}
                        </select>
                    {/if}
                    <p class="text-xs text-muted-foreground mt-1">
                        Le rôle détermine les permissions du membre du staff pour cet événement
                    </p>
                </div>

                <TellPerson person={selectedStaff} textMessages={data.textMessages} bind:notify disabled={processing} />

                <div class="flex items-center gap-3">
                    <SendButton type="button" busy={assign.busy} disabled={processing} doing="Enregistrement…"
                        onclick={assignStaff} class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors">
                        <CheckCircle2 size={16} />
                        <span>Assigner</span>
                    </SendButton>
                    <button
                        onclick={closeAddForm}
                        class="inline-flex items-center gap-2 px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors"
                        disabled={processing}
                    >
                        <X size={16} />
                        <span>Annuler</span>
                    </button>
                </div>
                <SendProblem problem={assign.problem} />
            </div>
        </div>
    {/if}

    <!-- Staff List -->
    {#if loading}
        <div class="bg-background border border-border-card rounded-lg p-8 text-center">
            <Loader2 size={32} class="animate-spin mx-auto text-muted-foreground" />
            <p class="text-muted-foreground mt-4">Chargement des assignations du staff...</p>
        </div>
    {:else if unread.team}
        <div class="bg-background border border-border-card rounded-lg p-8">
            <ListNotLoaded text={STAFF_NOT_LOADED} retry={() => loadData(true)} class="justify-center" />
        </div>
    {:else if eventStaff.length === 0}
        <div class="bg-background border border-border-card rounded-lg p-8 text-center">
            <p class="text-muted-foreground">
                Aucun membre du staff assigné à cet événement pour le moment.
            </p>
        </div>
    {:else if wide.current !== false}
        <!-- `@container`: the width of what is seen, for the permissions under a row. -->
        <SlidingBox label="Équipe de l’événement" class="hidden lg:block bg-background border border-border-card rounded-lg" scrollerClass="@container">
                <table class="w-full">
                    <thead class="bg-muted border-b border-border-card">
                        <tr>
                            <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Membre du staff
                            </th>
                            <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Rôle
                            </th>
                            <th class="px-4 xl:px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider xl:whitespace-nowrap">
                                Assigné le
                            </th>
                            <th class="px-4 xl:px-6 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-border-card">
                        {#each eventStaff as staff (staff.id)}
                            <tr class="hover:bg-muted/50 transition-colors">
                                <td class="px-4 xl:px-6 py-4">
                                    <div class="flex items-center gap-3">
                                        <div class="w-8 h-8 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                                            <span class="text-xs font-semibold text-primary uppercase">
                                                {staff.user.firstName[0]}{staff.user.lastName[0]}
                                            </span>
                                        </div>
                                        <div>
                                            <p class="text-sm font-medium text-foreground">
                                                {staff.user.firstName} {staff.user.lastName}
                                                {@render switchedOff(staff)}
                                            </p>
                                            <p class="text-xs text-muted-foreground">{staff.user.email}</p>
                                        </div>
                                    </div>
                                </td>
                                <td class="px-4 xl:px-6 py-4">
                                    {@render roleOf(staff, "px-2 py-1")}
                                </td>
                                <td class="px-4 xl:px-6 py-4 xl:whitespace-nowrap">
                                    <p class="text-sm text-muted-foreground">
                                        {shortDate(new Date(staff.createdAt), PARIS)}
                                    </p>
                                </td>
                                <td class="px-4 xl:px-6 py-4">
                                    {@render staffActions(staff)}
                                </td>
                            </tr>
                            {#if adjustingUserId === staff.userId}
                                <tr class="bg-muted/30">
                                    <td colspan="4" class="p-0">
                                        <div class="sticky left-0 w-[100cqw] p-4 sm:p-6">
                                            {@render permissionsOf(staff)}
                                        </div>
                                    </td>
                                </tr>
                            {/if}
                        {/each}
                    </tbody>
                </table>
        </SlidingBox>
    {:else}
        <div class="space-y-3 lg:hidden">
            {#each eventStaff as staff (staff.id)}
                <div>
                    {#snippet role()}
                        {@render roleOf(staff, "w-full min-h-11 px-3")}
                    {/snippet}
                    <ValuesCard
                        title="{staff.user.firstName} {staff.user.lastName}"
                        level={3}
                        values={[
                            { name: "Rôle", value: role, wide: true },
                            { name: "Assigné le", value: shortDate(new Date(staff.createdAt), PARIS), wide: true },
                        ]}
                    >
                        {#snippet under()}
                            <p class="text-sm text-foreground-alt break-all">{staff.user.email}</p>
                            {@render switchedOff(staff)}
                        {/snippet}
                        {#snippet actions()}
                            {@render staffActions(staff, true)}
                        {/snippet}
                    </ValuesCard>
                    {#if adjustingUserId === staff.userId}
                        <div class="mt-1 rounded-lg border border-border-card bg-muted/30 p-4">
                            {@render permissionsOf(staff)}
                        </div>
                    {/if}
                </div>
            {/each}
        </div>
    {/if}

</div>

<Question bind:this={question} />
