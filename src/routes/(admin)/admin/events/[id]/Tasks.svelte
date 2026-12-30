<script lang="ts">
	import { dateTime } from '#lib/utils/french-dates.ts';
    import { onMount, tick } from 'svelte';
    import { enhance } from "$app/forms";
    import { browser } from "$app/env";
    import {
        Plus,
        Trash2,
        Loader2,
        CheckCircle2,
        X,
        Circle,
        Clock,
        AlertCircle,
        Edit,
    } from "@lucide/svelte";
    import type { PageData, ActionData } from "./$types";
    import type { EventStaffWithUser } from "#lib/server/services/event-staff.ts";
    import FieldRefusal from "#lib/components/admin/FieldRefusal.svelte";
    import ListNotLoaded from "#lib/components/admin/ListNotLoaded.svelte";
    import RowActions from "#lib/components/admin/RowActions.svelte";
    import type { RowActionItem } from "#lib/components/admin/row-actions.ts";
    import { isAdrift, rowButton } from "#lib/actions/focus-back.ts";
    import { wideScreen } from "#lib/utils/wide-screen.svelte.ts";
    import SendButton from "#lib/components/admin/SendButton.svelte";
    import SendProblem from "#lib/components/admin/SendProblem.svelte";
    import { readList } from "#lib/utils/read-list.ts";
    import { sending } from "#lib/utils/sending.svelte.ts";
    import { getToastContext } from "#lib/components/toast/state.svelte.ts";
    import Modal from "#lib/components/ui/Modal.svelte";
    import Drawer from "#lib/components/ui/Drawer.svelte";
    import { emptyKeptText, keptText } from "#lib/utils/kept-text.svelte.ts";
    import { clockOf, dayOf, wallClockToInstant } from "#lib/utils/event-time.ts";
    import TellPerson, { whatWasSent } from "./TellPerson.svelte";

    interface Props {
        data: PageData;
        form?: ActionData;
        /** Who a task can go to: the list of « Staff ». */
        eventStaff: EventStaffWithUser[];
    }

    let { data, form, eventStaff }: Props = $props();

    const toast = getToastContext();
    const wide = wideScreen();
    const actionsOf = (task: Task): RowActionItem[] => [
        { label: 'Modifier', icon: Edit, run: (from) => openEditDialog(task, from) },
        { label: 'Supprimer', icon: Trash2, danger: true, run: (from) => openDeleteDialog(task, from) },
    ];
    /** Where the keyboard goes once the task that was asked about has left the list. */
    let goOn = () => {};

    interface Task {
        id: string;
        eventId: string;
        assignedTo: string | null;
        createdBy: string;
        title: string;
        description: string | null;
        dueDate: Date | null;
        status: 'pending' | 'in_progress' | 'done';
        priority: 'low' | 'medium' | 'high';
        createdAt: Date;
        updatedAt: Date;
        assignedToUser: {
            id: string;
            email: string;
            role: string;
            firstName: string;
            lastName: string;
            phone: string | null;
        } | null;
    }

    interface TaskSummary {
        total: number;
        pending: number;
        inProgress: number;
        done: number;
    }

    let tasks = $state<Task[]>([]);
    let taskSummary = $state<TaskSummary>({ total: 0, pending: 0, inProgress: 0, done: 0 });
    let loading = $state(true);
    let showCreateForm = $state(false);
    let deleteDialogOpen = $state(false);
    let editDialogOpen = $state(false);
    let selectedTask = $state<Task | null>(null);

    // Mobile detection
    let isMobile = $state(false);
    if (browser) {
        isMobile = window.innerWidth < 768;
        window.addEventListener("resize", () => {
            isMobile = window.innerWidth < 768;
        });
    }

    // Create form state
    let taskTitle = $state('');
    let taskDescription = $state('');
    let taskAssignedTo = $state('');
    let taskDueDate = $state('');
    let taskPriority = $state<'low' | 'medium' | 'high'>('medium');
    let taskNotify = $state(true);
    const team = $derived(eventStaff.map((staff) => staff.user));
    const taskPerson = $derived(team.find((person) => person.id === taskAssignedTo));

    // Edit form state
    let editTitle = $state('');
    let editDescription = $state('');
    let editAssignedTo = $state('');
    let editDueDate = $state('');
    let editPriority = $state<'low' | 'medium' | 'high'>('medium');
    let editStatus = $state<'pending' | 'in_progress' | 'done'>('pending');
    let editNotify = $state(true);
    // Someone who left the team keeps their tasks.
    const leftTeam = $derived.by(() => {
        const person = selectedTask?.assignedToUser;
        return person && !team.some((member) => member.id === person.id) ? person : undefined;
    });
    const editPerson = $derived([...team, leftTeam].find((person) => person?.id === editAssignedTo));
    const samePerson = $derived(editAssignedTo === (selectedTask?.assignedTo ?? ''));

    // A deadline is typed, shown and read back on the Event's clock (ADR 0006):
    // saving a task must not move it.
    const zone = $derived(data.event.timeZone);

    function toField(deadline: Date | string | null): string {
        return deadline ? `${dayOf(deadline, zone)}T${clockOf(deadline, zone)}` : '';
    }

    function fromField(typed: string): Date | null {
        if (!typed) return null;
        const [day, clock] = typed.split('T');
        const [hours, minutes] = clock.split(':').map(Number);
        return wallClockToInstant(day, hours * 60 + minutes, zone);
    }

    /** Nothing is known of the tasks: not the same as none. */
    let unread = $state(false);

    async function loadData(quiet = false) {
        if (!quiet) loading = true;
        const answer = await readList<{ tasks?: Task[]; summary?: TaskSummary }>(`/api/admin/events/${data.event.id}/tasks`);
        if (answer) {
            tasks = answer.tasks || [];
            taskSummary = answer.summary || { total: 0, pending: 0, inProgress: 0, done: 0 };
        }
        if (answer || !quiet) unread = !answer;
        loading = false;
    }

    const JSON_HEADERS = { 'Content-Type': 'application/json' };
    // Whoever gets the task is told.
    const create = sending({ says: 'once' });
    const edit = sending({ says: () => (editPerson && !samePerson && editNotify ? 'once' : 'text') });
    const remove = sending({ says: 'button' });
    const processing = $derived(create.busy || edit.busy || remove.busy);

    onMount(() => {
        loadData();
    });

    /** Someone comes back to the page: the list as it is now, without a word. */
    export const reload = () => loadData(true);

    function closeCreateForm() {
        showCreateForm = false;
        create.clear();
        taskTitle = '';
        taskDescription = '';
        taskAssignedTo = '';
        taskDueDate = '';
        taskPriority = 'medium';
        taskNotify = true;
    }

    /** For the browser, which says it under « Titre » and puts the cursor there: a title of
     * spaces alone too, which `required` lets through. */
    const wantsTitle = (title: string) => (field: HTMLInputElement) =>
        field.setCustomValidity(title.trim() ? '' : 'Le titre de la tâche est requis');

    function submit(send: () => unknown) {
        return (event: SubmitEvent) => {
            event.preventDefault();
            send();
        };
    }

    async function createTask() {
        if (!taskTitle.trim()) return;

        const body = JSON.stringify({
            eventId: data.event.id,
            assignedTo: taskAssignedTo || null,
            title: taskTitle.trim(),
            description: taskDescription.trim() || null,
            dueDate: fromField(taskDueDate),
            priority: taskPriority,
            notify: taskNotify,
        });
        await create.request('/api/admin/tasks', { method: 'POST', headers: JSON_HEADERS, body }, async () => {
            toast.success(
                'Tâche créée',
                taskPerson ? whatWasSent(taskPerson, data.textMessages, taskNotify) : 'Elle n’est confiée à personne.',
            );
            closeCreateForm();
            await loadData();
        });
    }

    const deleteTask = (task: Task) =>
        remove.request(`/api/admin/tasks/${task.id}`, { method: 'DELETE' }, async () => {
            toast.success('Tâche supprimée');
            deleteDialogOpen = false;
            selectedTask = null;
            // Without the spinner, which would take every row away.
            await loadData(true);
            await tick();
            if (isAdrift()) goOn();
        });

    /** `from` has the keyboard for the window to give it back: Safari gives none at a click. */
    function openDeleteDialog(task: Task, from: HTMLButtonElement) {
        from.focus({ preventScroll: true });
        goOn = rowButton(from);
        selectedTask = task;
        remove.clear();
        deleteDialogOpen = true;
    }

    // What was typed on a task is kept when its window is closed by accident, for that
    // task only. Only what was changed: the rest follows what is saved since.
    const editKey = (task: Task) => `task:${task.id}`;
    const keptEdit = (task: Task) => keptText(editKey(task), () => ({ typed: {} as Partial<EditFields> }));

    function savedFields(task: Task) {
        return {
            title: task.title,
            description: task.description || '',
            assignedTo: task.assignedTo || '',
            dueDate: toField(task.dueDate),
            priority: task.priority,
            status: task.status,
            notify: true,
        };
    }
    type EditFields = ReturnType<typeof savedFields>;

    function openEditDialog(task: Task, from: HTMLButtonElement) {
        from.focus({ preventScroll: true });
        selectedTask = task;
        edit.clear();
        ({
            title: editTitle,
            description: editDescription,
            assignedTo: editAssignedTo,
            dueDate: editDueDate,
            priority: editPriority,
            status: editStatus,
            notify: editNotify,
        } = { ...savedFields(task), ...keptEdit(task).typed });
        editDialogOpen = true;
    }

    $effect(() => {
        if (!editDialogOpen || !selectedTask) return;
        const saved = savedFields(selectedTask);
        const entered: EditFields = {
            title: editTitle,
            description: editDescription,
            assignedTo: editAssignedTo,
            dueDate: editDueDate,
            priority: editPriority,
            status: editStatus,
            notify: editNotify,
        };
        keptEdit(selectedTask).typed = Object.fromEntries(
            Object.entries(entered).filter(([name, value]) => value !== saved[name as keyof EditFields]),
        );
    });

    function cancelEdit() {
        if (selectedTask) emptyKeptText(editKey(selectedTask));
        editDialogOpen = false;
    }

    async function updateTask() {
        if (!selectedTask || !editTitle.trim()) return;

        const edited = selectedTask;
        const body = JSON.stringify({
            assignedTo: editAssignedTo || null,
            title: editTitle.trim(),
            description: editDescription.trim() || null,
            dueDate: fromField(editDueDate),
            priority: editPriority,
            status: editStatus,
            notify: editNotify,
        });
        await edit.request(`/api/admin/tasks/${edited.id}`, { method: 'PUT', headers: JSON_HEADERS, body }, async () => {
            toast.success(
                'Tâche modifiée',
                editPerson && !samePerson ? whatWasSent(editPerson, data.textMessages, editNotify) : `« ${editTitle.trim()} »`,
            );
            emptyKeptText(editKey(edited));
            editDialogOpen = false;
            await loadData(true);
        });
    }

    function getStatusBadge(status: string) {
        switch (status) {
            case 'done':
                return { class: 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-300', icon: CheckCircle2, label: 'Terminé' };
            case 'in_progress':
                return { class: 'bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-300', icon: Clock, label: 'En cours' };
            case 'pending':
                return { class: 'bg-muted text-foreground-alt', icon: Circle, label: 'À faire' };
            default:
                return { class: 'bg-muted text-foreground-alt', icon: AlertCircle, label: status };
        }
    }

    function priorityLabel(priority: string) {
        switch (priority) {
            case 'high':
                return 'Haute';
            case 'medium':
                return 'Moyenne';
            case 'low':
                return 'Basse';
            default:
                return priority;
        }
    }

    function getPriorityBadge(priority: string) {
        switch (priority) {
            case 'high':
                return 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300';
            case 'medium':
                return 'bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-300';
            case 'low':
                return 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-300';
            default:
                return 'bg-muted text-foreground-alt';
        }
    }

    function formatDate(date: Date | string | null): string {
        if (!date) return 'Aucune date d\'échéance';
        // On the Event's clock, as it was typed.
        return dateTime(new Date(date), zone);
    }
</script>

<div class="space-y-6">
    <!-- Summary -->
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div class="bg-background border border-border-card rounded-lg p-4">
            <p class="text-2xl font-bold text-foreground">{unread ? '—' : taskSummary.total}</p>
            <p class="text-sm text-muted-foreground">Total des tâches</p>
        </div>
        <div class="bg-background border border-border-card rounded-lg p-4">
            <p class="text-2xl font-bold text-muted-foreground">{unread ? '—' : taskSummary.pending}</p>
            <p class="text-sm text-muted-foreground">À faire</p>
        </div>
        <div class="bg-background border border-border-card rounded-lg p-4">
            <p class="text-2xl font-bold text-yellow-700 dark:text-yellow-300">{unread ? '—' : taskSummary.inProgress}</p>
            <p class="text-sm text-muted-foreground">En cours</p>
        </div>
        <div class="bg-background border border-border-card rounded-lg p-4">
            <p class="text-2xl font-bold text-green-700 dark:text-green-300">{unread ? '—' : taskSummary.done}</p>
            <p class="text-sm text-muted-foreground">Terminées</p>
        </div>
    </div>

    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-semibold text-foreground">Tâches de l'événement</h2>
        <button
            onclick={() => showCreateForm = !showCreateForm}
            class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
            disabled={processing}
        >
            <Plus size={18} />
            <span>Ajouter une tâche</span>
        </button>
    </div>

    <!-- Create Task Form -->
    {#if showCreateForm}
        <div class="bg-background border border-border-card rounded-lg p-6">
            <h3 class="text-md font-semibold mb-4">Créer une nouvelle tâche</h3>

            <form class="space-y-4" onsubmit={submit(createTask)}>
                <div>
                    <label for="task-title" class="block text-sm font-medium text-foreground mb-2">
                        Titre *
                    </label>
                    <input
                        id="task-title"
                        type="text"
                        name="title"
                        required
                        {@attach wantsTitle(taskTitle)}
                        bind:value={taskTitle}
                        placeholder="Entrez le titre de la tâche..."
                        class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                        disabled={processing}
                    />
                    <FieldRefusal send={create} name="title" of="task-title" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
                </div>

                <div>
                    <label for="task-description" class="block text-sm font-medium text-foreground mb-2">
                        Description
                    </label>
                    <textarea
                        id="task-description"
                        bind:value={taskDescription}
                        placeholder="Entrez la description de la tâche..."
                        rows="3"
                        class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                        disabled={processing}
                    ></textarea>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label for="task-assignee" class="block text-sm font-medium text-foreground mb-2">
                            Confier à
                        </label>
                        <select
                            id="task-assignee"
                            bind:value={taskAssignedTo}
                            class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                            disabled={processing}
                        >
                            <option value="">Personne pour l’instant</option>
                            {#each team as person (person.id)}
                                <option value={person.id}>{person.firstName} {person.lastName} ({person.email})</option>
                            {/each}
                        </select>
                    </div>

                    <div>
                        <label for="task-priority" class="block text-sm font-medium text-foreground mb-2">
                            Priorité
                        </label>
                        <select
                            id="task-priority"
                            bind:value={taskPriority}
                            class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                            disabled={processing}
                        >
                            <option value="low">Basse</option>
                            <option value="medium">Moyenne</option>
                            <option value="high">Haute</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label for="task-due-date" class="block text-sm font-medium text-foreground mb-2">
                        Date d'échéance
                    </label>
                    <input
                        id="task-due-date"
                        type="datetime-local"
                        bind:value={taskDueDate}
                        class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                        disabled={processing}
                    />
                </div>

                <TellPerson person={taskPerson} textMessages={data.textMessages} bind:notify={taskNotify} disabled={processing} />

                <div class="flex items-center gap-3">
                    <SendButton busy={create.busy} disabled={processing} doing="Création…" class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors">
                        <CheckCircle2 size={16} />
                        <span>Créer la tâche</span>
                    </SendButton>
                    <button
                        type="button"
                        onclick={closeCreateForm}
                        class="inline-flex items-center gap-2 px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors"
                        disabled={processing}
                    >
                        <X size={16} />
                        <span>Annuler</span>
                    </button>
                </div>
                <SendProblem problem={create.problem} />
            </form>
        </div>
    {/if}

    <!-- Tasks List -->
    {#if loading}
        <div class="bg-background border border-border-card rounded-lg p-8 text-center">
            <Loader2 size={32} class="animate-spin mx-auto text-muted-foreground" />
            <p class="text-muted-foreground mt-4">Chargement des tâches...</p>
        </div>
    {:else if unread}
        <div class="bg-background border border-border-card rounded-lg p-8">
            <ListNotLoaded text="Les tâches n’ont pas pu être chargées." retry={() => loadData(true)} class="justify-center" />
        </div>
    {:else if tasks.length === 0}
        <div class="bg-background border border-border-card rounded-lg p-8 text-center">
            <p class="text-muted-foreground">
                Aucune tâche créée pour cet événement pour le moment.
            </p>
        </div>
    {:else}
        <div class="space-y-3">
            {#each tasks as task (task.id)}
                {@const statusBadge = getStatusBadge(task.status)}
                <div class="bg-background border border-border-card rounded-lg p-4 hover:bg-muted/50 transition-colors">
                    <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-4">
                        <div class="flex-1 min-w-0">
                            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
                                <h3 class="min-w-0 basis-full break-words text-base font-semibold text-foreground lg:basis-auto">{task.title}</h3>
                                <span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium {getPriorityBadge(task.priority)}">
                                    {priorityLabel(task.priority)}
                                </span>
                            </div>
                            {#if task.description}
                                <p class="text-sm text-muted-foreground mb-2 line-clamp-2">{task.description}</p>
                            {/if}
                            <div class="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                                <span class="flex items-center gap-1">
                                    <svelte:component this={statusBadge.icon} size={14} />
                                    {statusBadge.label}
                                </span>
                                {#if task.assignedToUser}
                                    <span>• {task.assignedToUser.firstName} {task.assignedToUser.lastName}</span>
                                {:else}
                                    <span>• Confiée à personne</span>
                                {/if}
                                <span>• {formatDate(task.dueDate)}</span>
                            </div>
                        </div>
                        <RowActions name={task.title} list="event-tasks" actions={actionsOf(task)} card={wide.current === false} />
                    </div>
                </div>
            {/each}
        </div>
    {/if}
</div>

<!-- Delete Task Dialog/Drawer -->
{#if isMobile}
    <Drawer bind:isOpen={deleteDialogOpen} label="Supprimer la tâche">
        <div class="sticky top-0 bg-background pb-4 border-b border-border-card -mx-4 px-4 -mt-4 pt-4 z-10">
            <div class="flex items-center justify-between mb-2">
                <h2 class="text-xl font-semibold tracking-tight">Supprimer la tâche</h2>
                <button type="button" onclick={() => (deleteDialogOpen = false)} aria-label="Fermer" class="-m-1 p-3 hover:bg-muted rounded-md transition-colors">
                    <X class="text-foreground size-5" />
                </button>
            </div>
            <p class="text-muted-foreground text-sm">
                Êtes-vous sûr de vouloir supprimer la tâche "{selectedTask?.title}" ? Cette action ne peut pas être annulée.
            </p>
        </div>
        <div class="pt-4">
            <div class="flex w-full justify-end gap-3">
                <button type="button" onclick={() => (deleteDialogOpen = false)}
                    class="min-h-11 px-4 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm">
                    Annuler
                </button>
                <SendButton type="button" busy={remove.busy} disabled={processing} doing="Suppression…"
                    onclick={() => selectedTask && deleteTask(selectedTask)} class="min-h-11 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm">
                    Supprimer
                </SendButton>
            </div>
            <SendProblem problem={remove.problem} />
        </div>
    </Drawer>
{:else}
    <Modal
        bind:isOpen={deleteDialogOpen}
        title="Supprimer la tâche"
        description="Êtes-vous sûr de vouloir supprimer la tâche '{selectedTask?.title}' ? Cette action ne peut pas être annulée."
    >
        <div class="flex w-full justify-end gap-3 mt-6">
            <button type="button" onclick={() => (deleteDialogOpen = false)}
                class="px-6 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium">
                Annuler
            </button>
            <SendButton type="button" busy={remove.busy} disabled={processing} doing="Suppression…"
                onclick={() => selectedTask && deleteTask(selectedTask)} class="px-6 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium">
                Supprimer
            </SendButton>
        </div>
        <SendProblem problem={remove.problem} />
    </Modal>
{/if}

<!-- Edit Task Dialog/Drawer -->
{#if isMobile}
    <Drawer bind:isOpen={editDialogOpen} label="Modifier la tâche">
        <div class="sticky top-0 bg-background pb-4 border-b border-border-card -mx-4 px-4 -mt-4 pt-4 z-10">
            <div class="flex items-center justify-between mb-2">
                <h2 class="text-xl font-semibold tracking-tight">Modifier la tâche</h2>
                <button type="button" onclick={() => (editDialogOpen = false)} aria-label="Fermer" class="-m-1 p-3 hover:bg-muted rounded-md transition-colors">
                    <X class="text-foreground size-5" />
                </button>
            </div>
            <p class="text-muted-foreground text-sm">Mettre à jour les détails de la tâche</p>
        </div>
        <form class="pt-4 space-y-4" onsubmit={submit(updateTask)}>
            <div>
                <label for="edit-task-title" class="block text-sm font-medium text-foreground mb-2">
                    Titre *
                </label>
                <input
                    id="edit-task-title"
                    type="text"
                    name="title"
                    required
                    {@attach wantsTitle(editTitle)}
                    bind:value={editTitle}
                    placeholder="Entrez le titre de la tâche..."
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                />
                <FieldRefusal send={edit} name="title" of="edit-task-title" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
            </div>

            <div>
                <label for="edit-task-description" class="block text-sm font-medium text-foreground mb-2">
                    Description
                </label>
                <textarea
                    id="edit-task-description"
                    bind:value={editDescription}
                    placeholder="Entrez la description de la tâche..."
                    rows="3"
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                ></textarea>
            </div>

            <div>
                <label for="edit-task-assignee" class="block text-sm font-medium text-foreground mb-2">
                    Confier à
                </label>
                <select
                    id="edit-task-assignee"
                    bind:value={editAssignedTo}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                >
                    <option value="">Personne pour l’instant</option>
                    {#each team as person (person.id)}
                        <option value={person.id}>{person.firstName} {person.lastName} ({person.email})</option>
                    {/each}
                    {#if leftTeam}
                        <option value={leftTeam.id}>{leftTeam.firstName} {leftTeam.lastName} (n’est plus dans l’équipe)</option>
                    {/if}
                </select>
            </div>

            <div>
                <label for="edit-task-status" class="block text-sm font-medium text-foreground mb-2">
                    Statut
                </label>
                <select
                    id="edit-task-status"
                    bind:value={editStatus}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                >
                    <option value="pending">À faire</option>
                    <option value="in_progress">En cours</option>
                    <option value="done">Terminé</option>
                </select>
            </div>

            <div>
                <label for="edit-task-priority" class="block text-sm font-medium text-foreground mb-2">
                    Priorité
                </label>
                <select
                    id="edit-task-priority"
                    bind:value={editPriority}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                >
                    <option value="low">Basse</option>
                    <option value="medium">Moyenne</option>
                    <option value="high">Haute</option>
                </select>
            </div>

            <div>
                <label for="edit-task-due-date" class="block text-sm font-medium text-foreground mb-2">
                    Date d'échéance
                </label>
                <input
                    id="edit-task-due-date"
                    type="datetime-local"
                    bind:value={editDueDate}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                />
            </div>

            <TellPerson person={editPerson} known={samePerson} textMessages={data.textMessages} bind:notify={editNotify} disabled={processing} />

            <div data-drawer-end>
                <!-- Above the buttons, which so stay under the finger when a reason comes. -->
                <SendProblem problem={edit.problem} place={edit.problem ? "mb-3" : ""} />
                <div class="flex w-full justify-end gap-3">
                    <button type="button" onclick={cancelEdit}
                        class="min-h-11 px-4 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm">
                        Annuler
                    </button>
                    <SendButton busy={edit.busy} disabled={processing} doing="Enregistrement…"
                        class="min-h-11 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium text-sm">
                        Enregistrer
                    </SendButton>
                </div>
            </div>
        </form>
    </Drawer>
{:else}
    <Modal
        bind:isOpen={editDialogOpen}
        title="Modifier la tâche"
        description="Mettre à jour les détails de la tâche"
    >
        <form onsubmit={submit(updateTask)}>
        <div class="grid grid-cols-2 gap-4 pt-6">
            <div class="col-span-2">
                <label for="edit-task-title-d" class="block text-sm font-medium text-foreground mb-2">
                    Titre *
                </label>
                <input
                    id="edit-task-title-d"
                    type="text"
                    name="title"
                    required
                    {@attach wantsTitle(editTitle)}
                    bind:value={editTitle}
                    placeholder="Entrez le titre de la tâche..."
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                />
                <FieldRefusal send={edit} name="title" of="edit-task-title-d" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
            </div>

            <div class="col-span-2">
                <label for="edit-task-description-d" class="block text-sm font-medium text-foreground mb-2">
                    Description
                </label>
                <textarea
                    id="edit-task-description-d"
                    bind:value={editDescription}
                    placeholder="Entrez la description de la tâche..."
                    rows="3"
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                ></textarea>
            </div>

            <div>
                <label for="edit-task-assignee-d" class="block text-sm font-medium text-foreground mb-2">
                    Confier à
                </label>
                <select
                    id="edit-task-assignee-d"
                    bind:value={editAssignedTo}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                >
                    <option value="">Personne pour l’instant</option>
                    {#each team as person (person.id)}
                        <option value={person.id}>{person.firstName} {person.lastName} ({person.email})</option>
                    {/each}
                    {#if leftTeam}
                        <option value={leftTeam.id}>{leftTeam.firstName} {leftTeam.lastName} (n’est plus dans l’équipe)</option>
                    {/if}
                </select>
            </div>

            <div>
                <label for="edit-task-status-d" class="block text-sm font-medium text-foreground mb-2">
                    Statut
                </label>
                <select
                    id="edit-task-status-d"
                    bind:value={editStatus}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                >
                    <option value="pending">À faire</option>
                    <option value="in_progress">En cours</option>
                    <option value="done">Terminé</option>
                </select>
            </div>

            <div>
                <label for="edit-task-priority-d" class="block text-sm font-medium text-foreground mb-2">
                    Priorité
                </label>
                <select
                    id="edit-task-priority-d"
                    bind:value={editPriority}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                >
                    <option value="low">Basse</option>
                    <option value="medium">Moyenne</option>
                    <option value="high">Haute</option>
                </select>
            </div>

            <div>
                <label for="edit-task-due-date-d" class="block text-sm font-medium text-foreground mb-2">
                    Date d'échéance
                </label>
                <input
                    id="edit-task-due-date-d"
                    type="datetime-local"
                    bind:value={editDueDate}
                    class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                    disabled={processing}
                />
            </div>
        </div>

        <div class="pt-6">
            <TellPerson person={editPerson} known={samePerson} textMessages={data.textMessages} bind:notify={editNotify} disabled={processing} />
        </div>

        <div class="flex w-full justify-end gap-3 pt-6">
            <button type="button" onclick={cancelEdit}
                class="px-6 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium">
                Annuler
            </button>
            <SendButton busy={edit.busy} disabled={processing} doing="Enregistrement…"
                class="px-6 py-2.5 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium">
                Enregistrer
            </SendButton>
        </div>
        <SendProblem problem={edit.problem} />
        </form>
    </Modal>
{/if}
