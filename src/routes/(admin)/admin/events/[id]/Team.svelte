<script lang="ts">
	import { PARIS, shortDate } from '#lib/utils/french-dates.ts';
    import { onMount } from 'svelte';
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
    import { readList, ROLES_NOT_LOADED, STAFF_NOT_LOADED } from "#lib/utils/read-list.ts";
    import { sending } from "#lib/utils/sending.svelte.ts";
    import { getToastContext } from "#lib/components/toast/state.svelte.ts";
    import TellPerson, { whatWasSent } from "./TellPerson.svelte";
    import {
        STAFF_PERMISSIONS,
        STAFF_PERMISSION_LABELS_FR,
        ACTS_ON_PARTIES_PERMISSIONS,
        type StaffPermission,
    } from "#lib/staff/permissions.ts";

    interface Props {
        data: PageData;
        form?: ActionData;
        /** Read by « Tasks » too. */
        eventStaff: EventStaff[];
    }

    let { data, form, eventStaff = $bindable() }: Props = $props();

    const toast = getToastContext();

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

    // Adjustments that still differ from the role: a role edit can make a
    // stored grant or withdrawal redundant, and those aren't shown.
    function shownAdjustments(staff: EventStaff) {
        const role = new Set(staff.staffRole.permissions);
        return {
            granted: staff.grantedPermissions.filter((p) => !role.has(p)),
            withdrawn: staff.withdrawnPermissions.filter((p) => role.has(p)),
        };
    }

    // Ticking a permission that acts on parties also ticks the guest list.
    function toggleAdjust(perm: StaffPermission) {
        if (!adjustPermissions.includes(perm) && ACTS_ON_PARTIES_PERMISSIONS.has(perm)) {
            adjustPermissions = [...adjustPermissions, perm];
            if (!adjustPermissions.includes('guest_list')) {
                adjustPermissions = [...adjustPermissions, 'guest_list'];
            }
        } else {
            adjustPermissions = adjustPermissions.includes(perm)
                ? adjustPermissions.filter((p) => p !== perm)
                : [...adjustPermissions, perm];
        }
    }

    const saveAdjust = (userId: string) =>
        adjust.request(staffUrl, withBody('PATCH', { userId, permissions: adjustPermissions }), async () => {
            toast.success('Succès', 'Permissions ajustées');
            adjustingUserId = null;
            await loadData();
        });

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

<div class="space-y-6">
    <!-- Header -->
    <div class="flex items-center justify-between">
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
    {:else}
        <div class="bg-background border border-border-card rounded-lg overflow-hidden">
            <div class="overflow-x-auto">
                <table class="w-full">
                    <thead class="bg-muted border-b border-border-card">
                        <tr>
                            <th class="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Membre du staff
                            </th>
                            <th class="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Rôle
                            </th>
                            <th class="px-6 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                                Assigné le
                            </th>
                            <th class="px-6 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-border-card">
                        {#each eventStaff as staff (staff.id)}
                            {@const adjustments = shownAdjustments(staff)}
                            <tr class="hover:bg-muted/50 transition-colors">
                                <td class="px-6 py-4">
                                    <div class="flex items-center gap-3">
                                        <div class="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                                            <span class="text-xs font-semibold text-primary uppercase">
                                                {staff.user.firstName[0]}{staff.user.lastName[0]}
                                            </span>
                                        </div>
                                        <div>
                                            <p class="text-sm font-medium text-foreground">
                                                {staff.user.firstName} {staff.user.lastName}
                                                <!-- They keep their place in the team, and cannot sign in any more. -->
                                                {#if staff.user.role === 'user'}
                                                    <span class="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">Compte désactivé</span>
                                                {/if}
                                            </p>
                                            <p class="text-xs text-muted-foreground">{staff.user.email}</p>
                                        </div>
                                    </div>
                                </td>
                                <td class="px-6 py-4">
                                    <select
                                        aria-label="Rôle de {staff.user.firstName} {staff.user.lastName}"
                                        class="px-2 py-1 border border-border-input rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                                        value={staff.staffRole.id}
                                        disabled={processing}
                                        onchange={(e) => changeRole(staff, e.currentTarget)}
                                    >
                                        {#each allRolesForChange(staff.staffRole.id) as role (role.id)}
                                            <option value={role.id}>{role.name}</option>
                                        {/each}
                                    </select>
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
                                </td>
                                <td class="px-6 py-4">
                                    <p class="text-sm text-muted-foreground">
                                        {shortDate(new Date(staff.createdAt), PARIS)}
                                    </p>
                                </td>
                                <td class="px-6 py-4">
                                    <div class="flex items-center justify-end gap-1">
                                        <button
                                            onclick={() => startAdjust(staff)}
                                            class="inline-flex items-center gap-1.5 px-2 py-1.5 text-sm text-foreground hover:bg-muted rounded-lg transition-colors"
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
                                            class="p-2 text-red-600 hover:text-red-900 hover:bg-red-50 rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                                            title="Retirer de l'événement"
                                            disabled={processing}
                                        >
                                            <UserMinus size={16} />
                                        </button>
                                    </div>
                                </td>
                            </tr>
                            {#if adjustingUserId === staff.userId}
                                <tr class="bg-muted/30">
                                    <td colspan="4" class="px-6 py-4">
                                        <p class="text-sm font-medium text-foreground mb-2">
                                            Permissions de {staff.user.firstName} {staff.user.lastName}
                                        </p>
                                        <div class="grid grid-cols-2 md:grid-cols-3 gap-2">
                                            {#each STAFF_PERMISSIONS as perm (perm)}
                                                <label class="flex items-center gap-2 text-sm text-foreground">
                                                    <input
                                                        type="checkbox"
                                                        checked={adjustPermissions.includes(perm)}
                                                        onchange={() => toggleAdjust(perm)}
                                                    />
                                                    {STAFF_PERMISSION_LABELS_FR[perm]}
                                                </label>
                                            {/each}
                                        </div>
                                        <p class="text-xs text-muted-foreground mt-1">
                                            Cocher une permission agissant sur les groupes coche aussi la liste des invités.
                                        </p>
                                        <div class="flex items-center gap-2 mt-3">
                                            <SendButton
                                                type="button"
                                                busy={adjust.busy}
                                                disabled={processing}
                                                doing="Enregistrement…"
                                                onclick={() => saveAdjust(staff.userId)}
                                                class="inline-flex items-center gap-2 px-3 py-1.5 bg-foreground text-background rounded-lg text-sm hover:opacity-90 transition-colors"
                                            >
                                                <CheckCircle2 size={14} />
                                                <span>Enregistrer</span>
                                            </SendButton>
                                            <button
                                                onclick={() => (adjustingUserId = null)}
                                                class="inline-flex items-center gap-2 px-3 py-1.5 border border-border-input text-foreground rounded-lg text-sm hover:bg-muted transition-colors"
                                                disabled={processing}
                                            >
                                                <X size={14} />
                                                <span>Annuler</span>
                                            </button>
                                        </div>
                                        <SendProblem problem={adjust.problem} />
                                    </td>
                                </tr>
                            {/if}
                        {/each}
                    </tbody>
                </table>
            </div>
        </div>
    {/if}

</div>

<Question bind:this={question} />
