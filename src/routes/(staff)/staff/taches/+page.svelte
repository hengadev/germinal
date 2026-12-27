<script module lang="ts">
	// Both the mobile and the desktop instances share this module state:
	// the stagger plays on the first load only (issue 033), not on every
	// navigation back.
	let firstLoad = true;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { applyAction, enhance } from '$app/forms';
	import { fade } from 'svelte/transition';
	import { CheckCircle2, Circle, Clock } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { motion, REVEAL, stagger } from '#lib/components/staff/motion.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { refreshPage } from '#lib/staff/offline/pages.ts';
	import { callAction } from '#lib/staff/call-action.ts';
	import { deadlineLabel } from '#lib/components/staff/tasks/deadline.ts';

	let { data }: { data: PageData } = $props();

	onMount(() => {
		firstLoad = false;
	});

	const toast = getToastContext();

	// « À faire » (default) hides finished Tasks; « Toutes » shows everything.
	let showAll = $state(false);

	const visibleGroups = $derived(
		data.groups.map((group) => ({
			...group,
			tasks: showAll ? group.tasks : group.tasks.filter((t) => t.status !== 'done'),
		})).filter((group) => group.tasks.length > 0)
	);

	const TASK_STATUS_LABELS: Record<string, string> = {
		pending: 'À faire',
		in_progress: 'En cours',
		done: 'Terminée',
	};

	function titleOf(event: { titleFr: string | null; titleEn: string | null }): string {
		return event.titleFr || event.titleEn || 'Événement sans titre';
	}

	function statusBadge(status: string) {
		switch (status) {
			case 'done':
				return { class: 'bg-green-100 text-green-800', icon: CheckCircle2 };
			case 'in_progress':
				return { class: 'bg-blue-100 text-blue-800', icon: Clock };
			default:
				return { class: 'bg-muted text-foreground-alt', icon: Circle };
		}
	}

	type Undo = { taskId: string; status: string; stamp: string };

	/** Puts a finished task back where it was. The toast can outlive this page. */
	async function takeBack(title: string, undo: Undo) {
		const result = await callAction('/staff/taches?/undoTaskStatus', new URLSearchParams({ ...undo }));
		const failure = requestFailure(result);
		if (failure) {
			toast.error(title, failure, 10_000, { label: 'Annuler', run: () => takeBack(title, undo) });
			return;
		}
		if (result.type === 'redirect') return;
		if (result.type === 'failure') {
			toast.error(title, (result.data as { error?: string })?.error ?? 'Une erreur est survenue', 8000);
		} else {
			toast.success(`${title} : ${TASK_STATUS_LABELS[undo.status].toLowerCase()}`, '');
		}
		await refreshPage(toast);
	}

	function updateStatusEnhance(task: () => { title: string; status: string }) {
		return ({ formElement }: { formElement: HTMLFormElement }) =>
			async ({ result }: { result: import('$app/forms').ActionResult }) => {
				const { title } = task();
				// The list says what is recorded, so the same status can be chosen again.
				const asRecorded = () => (formElement.querySelector('select')!.value = task().status);
				const failure = requestFailure(result);
				if (failure) {
					asRecorded();
					toast.error(title, failure, 8000);
					return;
				}
				if (result.type === 'redirect') return applyAction(result);
				if (result.type === 'failure') {
					asRecorded();
					toast.error('Erreur', (result.data as { error?: string })?.error ?? 'Une erreur est survenue');
				} else {
					const undo = (result as { data?: { undo?: Undo | null } }).data?.undo;
					if (undo) {
						toast.success(`${title} : terminée`, '', 10_000, {
							label: 'Annuler',
							run: () => takeBack(title, undo)
						});
					} else {
						toast.success('Succès', 'Statut de la tâche mis à jour');
					}
				}
				await refreshPage(toast);
			};
	}
</script>

<svelte:head>
	<title>Mes tâches | Portail Staff</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="mb-6">
		<h1 class="text-2xl lg:text-3xl font-bold text-foreground">Mes tâches</h1>
		<p class="text-sm text-muted-foreground mt-1">
			Vos tâches, groupées par événement : le jour en cours d'abord.
		</p>
	</div>

	<!-- Filtre : À faire / Toutes -->
	<div class="mb-6 flex gap-2" role="group" aria-label="Filtrer les tâches">
		<button
			type="button"
			onclick={() => (showAll = false)}
			aria-pressed={!showAll}
			class="min-h-[44px] px-4 text-sm font-medium rounded-lg border transition-colors {!showAll
				? 'bg-foreground text-background border-foreground'
				: 'bg-background text-foreground-alt border-border-card hover:text-foreground'}"
		>
			À faire
		</button>
		<button
			type="button"
			onclick={() => (showAll = true)}
			aria-pressed={showAll}
			class="min-h-[44px] px-4 text-sm font-medium rounded-lg border transition-colors {showAll
				? 'bg-foreground text-background border-foreground'
				: 'bg-background text-foreground-alt border-border-card hover:text-foreground'}"
		>
			Toutes
		</button>
	</div>

	{#if visibleGroups.length === 0}
		<div class="bg-background border border-border-card rounded-lg p-8 text-center">
			<p class="text-muted-foreground">Aucune tâche à faire.</p>
		</div>
	{:else}
		<div class="space-y-6">
			{#each visibleGroups as group (group.event.id)}
				<section aria-label={titleOf(group.event)}>
					<h2 class="text-base font-semibold text-foreground mb-2">
						<a
							href="/staff/events/{group.event.id}"
							class="break-words hover:underline decoration-foreground/40"
						>
							{titleOf(group.event)}
						</a>
					</h2>
					<div class="bg-background border border-border-card rounded-lg divide-y divide-border-card">
							{#each group.tasks as task, i (task.id)}
								{@const badge = statusBadge(task.status)}
								<!-- A task marked done fades out of the « À faire » list
							     (issue 033). -->
								<div
									class="p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 {firstLoad ? REVEAL : ''}"
									style:animation-delay={firstLoad ? `${stagger(i)}ms` : undefined}
									out:fade={{ duration: motion(200) }}
								>
								<div class="flex-1 min-w-0 break-words">
									<h3 class="text-base font-semibold text-foreground">{task.title}</h3>
									{#if task.dueDate || task.priority === 'high'}
										{@const late = task.status !== 'done' && task.dueDate && task.dueDate < new Date(data.readAt)}
										<p class="mt-1 flex flex-wrap gap-x-3 text-sm text-foreground-alt tabular-nums">
											{#if task.dueDate}
												<span class={late ? 'font-medium text-red-700 dark:text-red-300' : ''}>
													{deadlineLabel(task.dueDate, task.status === 'done', group.event.timeZone, new Date(data.readAt))}
												</span>
											{/if}
											{#if task.priority === 'high'}
												<span class="font-medium text-foreground">Priorité haute</span>
											{/if}
										</p>
									{/if}
									{#if task.description}
										<p class="text-sm text-foreground-alt mt-1 whitespace-pre-line">{task.description}</p>
									{/if}
									<div class="flex items-center gap-2 mt-2">
										<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium {badge.class}">
											<svelte:component this={badge.icon} size={12} />
											{TASK_STATUS_LABELS[task.status] ?? task.status}
										</span>
									</div>
								</div>
								<form
									method="POST"
									action="?/updateTaskStatus"
									use:enhance={updateStatusEnhance(() => task)}
									class="flex shrink-0 items-center justify-end gap-2"
								>
									<input type="hidden" name="taskId" value={task.id} />
									<select
										name="status"
										value={task.status}
										onchange={(e) => e.currentTarget.form?.requestSubmit()}
										class="min-h-[44px] px-3 py-2 text-sm border border-border-input rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
										aria-label="Statut de la tâche"
									>
										<option value="pending">À faire</option>
										<option value="in_progress">En cours</option>
										<option value="done">Terminée</option>
									</select>
									<noscript><button type="submit" class="text-sm text-primary hover:underline">OK</button></noscript>
								</form>
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>
	{/if}
</div>
