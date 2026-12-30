<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { Mail, Phone, Send, Trash2, User } from '@lucide/svelte';
	import type { PageData } from './$types';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import RowAction from '#lib/components/admin/RowAction.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { phoneLink } from '#lib/utils/phone.ts';
	import { freeFr, namesFr, placesFr, waitingFr, type WaitingLine, type WaitingPerson } from '#lib/utils/waitlist-line.ts';

	let { data }: { data: PageData } = $props();

	const toast = getToastContext();

	// The two filters are in the address, and the server answers them.
	const list = listAddress();
	const filtered = $derived(Boolean(data.filters.session || data.filters.notified));
	const showAll = () => list.clear('session', 'notified');
	const shown = $derived(data.lines.reduce((total, line) => total + line.people.length, 0));
	const waiting = $derived(data.lines.reduce((total, line) => total + line.waiting, 0));

	const selectClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
	const rowButtonClass =
		'inline-flex items-center justify-center gap-2 min-h-11 lg:min-h-9 px-3 rounded-lg border border-border-input text-sm font-medium text-foreground hover:bg-muted transition-colors';

	let question = $state<Question>();

	/** Refused because the list has changed, or the message did not leave: show what is true now. */
	const readAgain = () => void refreshAll();

	const askNext = (line: WaitingLine, from: EventTarget | null) => {
		const { next, free } = line;
		const whom = namesFr(next.map(({ name, quantity }) => `${name} (${placesFr(quantity)})`));
		question?.ask(
			{
				title: 'Prévenir les prochains ?',
				text: `Le message part à ${whom}, pour ${free === null ? 'des places sans limite' : freeFr(free)}.`,
				confirm: next.length > 1 ? `Prévenir ${next.length} personnes` : 'Prévenir 1 personne',
				doing: 'Envoi…',
				says: 'once',
				plain: true,
				action: '?/notifyNext',
				fields: { session: line.id, entryIds: next.map(({ id }) => id) },
				done: ({ missed }) => {
					if (missed) toast.error('Tout le monde n’a pas été prévenu', missed);
				},
				again: () => {
					readAgain();
					return undefined;
				}
			},
			from
		);
	};

	const askOne = (line: WaitingLine, person: WaitingPerson, from: EventTarget | null) => {
		const free = line.free ?? 0;
		question?.ask(
			{
				title: `${free === 0 ? 'Aucune place libre' : `${freeFr(free)} pour une demande de ${person.quantity}`}. Écrire quand même à ${person.name} ?`,
				text:
					free === 0
						? 'Le message dira que le repas est complet pour le moment.'
						: 'Le message dira combien de places sont libres.',
				confirm: `Écrire à ${person.name}`,
				doing: 'Envoi…',
				says: 'once',
				plain: true,
				action: '?/notify',
				fields: { entryId: person.id, evenFull: 'yes' },
				again: () => {
					readAgain();
					return undefined;
				}
			},
			from
		);
	};

	const askDelete = (person: WaitingPerson, from: EventTarget | null) =>
		question?.ask(
			{
				title: `Supprimer la demande de ${person.name} ?`,
				text: 'Cette personne quitte la liste d’attente, sans être prévenue. Cette suppression est définitive.',
				confirm: 'Supprimer la demande',
				doing: 'Suppression…',
				action: '?/delete',
				fields: { entryIds: [person.id] }
			},
			from
		);

	const askDeleteExpired = (from: EventTarget | null) =>
		question?.ask(
			{
				title: 'Supprimer les demandes expirées ?',
				text: 'Toutes les demandes expirées et déjà prévenues quittent la liste d’attente. Cette suppression est définitive.',
				confirm: 'Supprimer les demandes',
				doing: 'Suppression…',
				action: '?/deleteExpired'
			},
			from
		);
</script>

<svelte:head>
	<title>Liste d’attente | Tableau de bord Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<h1 class="text-2xl font-semibold text-foreground mb-4 lg:mb-8">Liste d’attente</h1>

	<ListFilters
		active={[data.filters.session, data.filters.notified].filter(Boolean).length}
		results={shown}
		{filtered}
		onreset={showAll}
	>
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-session" class="block text-sm font-medium text-foreground-alt mb-1">Repas</label>
				<select id="{id}-session" value={data.filters.session} onchange={(event) => list.choose({ session: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les repas</option>
					{#each data.seatings as seating (seating.id)}
						<option value={seating.id}>{seating.title}</option>
					{/each}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-notified" class="block text-sm font-medium text-foreground-alt mb-1">Statut</label>
				<select id="{id}-notified" value={data.filters.notified} onchange={(event) => list.choose({ notified: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les statuts</option>
					<option value="pending">En attente</option>
					<option value="notified">Déjà prévenues</option>
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<span>{waitingFr(waiting)}</span>
		{/snippet}
	</ListFilters>

	{#if data.lines.length === 0 && filtered}
		<NoResult onreset={showAll} />
	{:else if data.lines.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<User size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground">Personne n’est sur la liste d’attente</h2>
		</div>
	{:else}
		<div class="space-y-6">
			{#each data.lines as line (line.id)}
				<section aria-labelledby="line-{line.id}" class="bg-background rounded-lg border border-border-card">
					<div class="p-4 border-b border-border-card lg:flex lg:items-start lg:justify-between lg:gap-6">
						<h2 id="line-{line.id}" class="min-w-0 break-words text-foreground lg:pt-1.5">
							<span class="font-semibold">{line.event} · {line.day} · {line.meal}</span>
							<span class="text-foreground-alt">· {line.seats} · {waitingFr(line.waiting)}</span>
						</h2>
						<div class="mt-3 lg:mt-0 lg:w-72 lg:shrink-0 lg:text-right">
							<!-- Off, it keeps the keyboard: it is where one comes back to after the question. -->
							<button
								type="button"
								data-asks="next"
								aria-label="Prévenir les prochains : {line.event}, {line.day}, {line.meal}"
								aria-disabled={line.off ? 'true' : undefined}
								aria-describedby={line.off ? `off-${line.id}` : undefined}
								onclick={(event) => !line.off && askNext(line, event.currentTarget)}
								class="inline-flex w-full lg:w-auto items-center justify-center gap-2 min-h-11 px-4 rounded-lg bg-foreground text-background text-sm font-medium transition-opacity {line.off
									? 'opacity-50 cursor-not-allowed'
									: 'hover:opacity-90'}"
							>
								<Send size={16} />
								Prévenir les prochains
							</button>
							{#if line.off}
								<p id="off-{line.id}" class="mt-2 text-sm text-foreground-alt">{line.off}</p>
							{/if}
						</div>
					</div>

					<ol class="divide-y divide-border-card">
						{#each line.people as person (person.id)}
							<li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 gap-y-3 p-4 xl:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)_21rem] xl:items-center">
								<span class="font-semibold tabular-nums text-foreground">{person.rank ?? ''}</span>
								<div class="min-w-0">
									<h3 class="font-medium text-foreground break-words">{person.name}</h3>
									<p class="text-sm text-foreground-alt break-words flex items-center gap-1.5">
										<Mail size={14} class="shrink-0" />
										<span class="min-w-0 break-all">{person.email}</span>
									</p>
									{#if person.phone}
										<a href={phoneLink(person.phone)} class="text-sm text-foreground-alt underline-offset-2 hover:underline inline-flex items-center gap-1.5 min-h-11 lg:min-h-0">
											<Phone size={14} class="shrink-0" />
											{person.phone}
										</a>
									{/if}
								</div>
								<div class="col-start-2 min-w-0 text-sm xl:col-start-auto">
									<p class="text-foreground">
										<span class="font-medium">{placesFr(person.quantity)}</span> · {person.says}
									</p>
									<p class="text-foreground-alt">{person.asked}</p>
								</div>
								<div class="col-start-2 flex flex-wrap gap-2 xl:col-start-auto xl:justify-end">
									{#if person.state === 'waits' && !line.closed}
										{#if person.hasRoom}
											<RowAction
												action="?/notify"
												fields={{ entryId: person.id }}
												says="once"
												doing="Envoi…"
												onrefused={readAgain}
												aria-label="Prévenir {person.name}"
												class={rowButtonClass}
											>
												Prévenir
											</RowAction>
										{:else}
											<button
												type="button"
												data-asks="one"
												aria-label="Prévenir {person.name}"
												onclick={(event) => askOne(line, person, event.currentTarget)}
												class={rowButtonClass}
											>
												Prévenir
											</button>
										{/if}
									{/if}
									{#if person.state === 'waits' || person.state === 'sending'}
										<RowAction
											action="?/markNotified"
											fields={{ entryIds: [person.id] }}
											doing="Enregistrement…"
											aria-label="Marquer comme prévenue : {person.name}"
											class={rowButtonClass}
										>
											Marquer comme prévenue
										</RowAction>
									{/if}
									<button
										type="button"
										data-asks="delete"
										aria-label="Supprimer la demande de {person.name}"
										onclick={(event) => askDelete(person, event.currentTarget)}
										class="inline-flex items-center justify-center min-h-11 min-w-11 lg:min-h-9 lg:min-w-9 rounded-lg text-red-700 dark:text-red-300 hover:bg-muted transition-colors"
									>
										<Trash2 size={16} />
									</button>
								</div>
							</li>
						{/each}
					</ol>
				</section>
			{/each}
		</div>

		<button
			type="button"
			onclick={(event) => askDeleteExpired(event.currentTarget)}
			class="mt-6 inline-flex items-center gap-2 min-h-11 px-4 rounded-lg border border-border-input text-sm font-medium text-red-700 dark:text-red-300 hover:bg-muted transition-colors"
		>
			<Trash2 size={16} class="shrink-0" />
			Supprimer les demandes expirées et déjà prévenues
		</button>
	{/if}
</div>

<Question bind:this={question} />
