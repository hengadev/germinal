<script lang="ts">
	import { ArrowLeft, CheckCircle, CalendarPlus } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import NewEventDialog from '#lib/components/admin/NewEventDialog.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { again } from '#lib/utils/sending.svelte.ts';
	import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
	import { guardForm } from '#lib/utils/leave-guard.svelte.ts';
	import { typedFields } from '#lib/utils/typed-fields.svelte.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const uid = $props.id();

	const typeLabels: Record<string, string> = {
		collaboration: 'Collaboration',
		new_project: 'Nouveau projet',
		join_roster: 'Rejoindre la liste',
		private_event: 'Privatisation',
		other: 'Autre'
	};

	const statusOptions = [
		{ value: 'new', label: 'Nouvelle' },
		{ value: 'discussing', label: 'En discussion' },
		{ value: 'quote_sent', label: 'Devis envoyé' },
		{ value: 'confirmed', label: 'Confirmée' },
		{ value: 'lost', label: 'Perdue' }
	];

	const demande = $derived(form?.demande ?? data.demande);

	const fields = typedFields(
		() => data.demande.id,
		() => ({ status: demande.status as string, adminNote: demande.adminNote ?? '' }),
		untrack(() => ({ error: form?.error, saved: !!form?.success }))
	);
	const guard = guardForm(() => fields.dirty);
	let saveButton = $state<HTMLButtonElement>();

	/** The window of « Créer l’événement », and whether its answer is on its way. */
	let paying = $state(false);
	let sending = $state(false);

	const create = fields.sends({
		says: again(),
		refused: untrack(() => form?.createError),
		reason: (answer) => answer.createError,
		// Said by the page, not behind the window.
		failed: () => {
			paying = sending = false;
		}
	});
	const send: SubmitFunction = (submission) =>
		(submission.action.search.startsWith('?/createEvent') ? create : fields.save).enhance(submission);

	function formatDate(date: Date): string {
		return new Date(date).toLocaleDateString('fr-FR', {
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}
</script>

<svelte:head>
	<title>Demande — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<a
		href="/admin/demandes"
		class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4"
	>
		<ArrowLeft size={14} /> Toutes les demandes
	</a>

	<div class="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
		<div>
			<h1 class="text-2xl font-semibold text-foreground">{demande.name}</h1>
			<p class="text-sm text-muted-foreground mt-1">
				<a href="mailto:{demande.email}" class="text-foreground-alt hover:text-foreground">{demande.email}</a>
				{#if demande.company}
					— {demande.company}
				{/if}
			</p>
		</div>
		<p class="text-sm text-muted-foreground">{formatDate(demande.createdAt)}</p>
	</div>

	<div class="grid gap-6 lg:grid-cols-[2fr_1fr]">
		<div class="grid gap-6">
			<div class="bg-background rounded-lg border border-border-card p-4 sm:p-6">
				<h2 class="text-sm font-semibold text-foreground-alt uppercase tracking-wider mb-3">Message</h2>
				<p class="text-sm text-foreground whitespace-pre-wrap">{demande.message}</p>
				<p class="mt-4 text-xs text-muted-foreground">
					Type : {typeLabels[demande.inquiryType] ?? demande.inquiryType}
				</p>
			</div>

			{#if demande.inquiryType === 'private_event'}
				<div class="bg-background rounded-lg border border-border-card p-4 sm:p-6">
					<h2 class="text-sm font-semibold text-foreground-alt uppercase tracking-wider mb-3">Privatisation</h2>
					<dl class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
						<div>
							<dt class="text-muted-foreground">Occasion</dt>
							<dd class="text-foreground">{demande.occasion ?? '—'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Dates souhaitées</dt>
							<dd class="text-foreground">{demande.preferredDates ?? '—'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Nombre d’invités</dt>
							<dd class="text-foreground">{demande.guestCount ?? '—'}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Budget</dt>
							<dd class="text-foreground">{demande.budget ?? '—'}</dd>
						</div>
					</dl>
					{#if data.linkedEvent}
						<a
							href="/admin/events/{data.linkedEvent.id}"
							class="inline-flex items-center gap-1 text-sm text-foreground-alt hover:text-foreground mt-1"
						>
							<CalendarPlus size={14} /> Événement : {data.linkedEvent.titleFr ?? data.linkedEvent.titleEn ?? data.linkedEvent.id}
						</a>
					{:else}
						<button
							type="button"
							onclick={() => (paying = true)}
							class="mt-1 inline-flex items-center gap-1 px-4 py-2 bg-foreground text-background rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
						>
							<CalendarPlus size={14} /> Créer l’événement
						</button>
						<SendProblem problem={create.problem} />
						<!-- Its answers are buttons of the note's form: what is typed there is saved with them, first. -->
						<NewEventDialog bind:isOpen={paying} bind:sending form="{uid}-demande" formaction="?/createEvent" />
					{/if}
				</div>
			{/if}
		</div>

		<div class="grid gap-6 content-start">
			<!-- Enter on the status saves: the answers of the window, above, are not its button. -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<form
				id="{uid}-demande"
				method="POST"
				action="?/save"
				class="bg-background rounded-lg border border-border-card p-4 sm:p-6 grid gap-4"
				use:enhance={send}
				oninput={fields.typing}
				onkeydown={(event) => {
					fields.typing();
					if (event.key === 'Enter' && event.target instanceof HTMLSelectElement) {
						event.preventDefault();
						event.currentTarget.requestSubmit(saveButton);
					}
				}}
			>
				<div>
					<label for="{uid}-status" class="block text-sm font-medium text-foreground-alt mb-1">Statut</label>
					<select
						id="{uid}-status"
						name="status"
						bind:value={fields.values.status}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					>
						{#each statusOptions as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</div>
				<div>
					<label for="{uid}-adminNote" class="block text-sm font-medium text-foreground-alt mb-1">Note privée</label>
					<textarea
						id="{uid}-adminNote"
						name="adminNote"
						rows="5"
						placeholder="Note interne, jamais visible par le visiteur…"
						bind:value={fields.values.adminNote}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					></textarea>
				</div>
				<div>
					<div class="flex items-center gap-2">
						<SendButton
							bind:element={saveButton}
							busy={fields.save.busy}
							doing="Enregistrement…"
							class="shrink-0 px-4 py-2 bg-foreground text-background rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
						>
							Enregistrer
						</SendButton>
						<span role="status" class="inline-flex items-center gap-1 whitespace-nowrap text-sm text-green-700 dark:text-green-300">
							{#if fields.justSaved}<CheckCircle size={16} /> Enregistré{/if}
						</span>
					</div>
					<SendProblem problem={fields.save.problem} place="mt-2 -mb-4 min-h-15" />
				</div>
			</form>
		</div>
	</div>
</div>

<LeaveDialog {guard} />
