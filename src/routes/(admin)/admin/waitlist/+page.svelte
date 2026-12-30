<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { Phone, Send, Trash2, User } from '@lucide/svelte';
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
		'inline-flex items-center justify-center gap-1 min-h-11 lg:min-h-9 px-3.5 sm:px-4 rounded-full bg-muted text-sm font-medium text-foreground hover:bg-foreground/10 transition-colors';

	// A phone: the place in the line, who, then what they asked and the buttons under the name.
	// From 1280 px all of it is on one line.
	const PERSON =
		'grid grid-cols-[2.125rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 py-3 xl:grid-cols-[2.125rem_minmax(0,1fr)_minmax(0,1fr)_23rem] xl:gap-x-5 xl:py-2.5';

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
	<title>Liste d’attente · Germinal Admin</title>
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
		<div class="rounded-[1.625rem] bg-muted p-12 text-center">
			<User size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground">Personne n’est sur la liste d’attente</h2>
		</div>
	{:else}
		<!-- A Seating, then one line a person in the order they asked: their place, who, how many
		     places and since when, then what can be done. -->
		<div class="space-y-9">
			{#each data.lines as line (line.id)}
				<section aria-labelledby="line-{line.id}">
					<div class="grid gap-x-6 gap-y-3 px-1 pb-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
						<h2 id="line-{line.id}" class="min-w-0 break-words text-[1.3rem] leading-tight text-foreground lg:text-[1.5rem]">
							<span>{line.event} · {line.day} · {line.meal}</span>
							<span class="mt-1 block text-sm leading-snug text-muted-foreground" style="font-family: var(--font-sans)">
								<span class="sr-only">·</span> {line.seats} · {waitingFr(line.waiting)}
							</span>
						</h2>
						<div class="lg:max-w-80 lg:text-right">
							<!-- Off, it keeps the keyboard: it is where one comes back to after the question. -->
							<button
								type="button"
								data-asks="next"
								aria-label="Prévenir les prochains : {line.event}, {line.day}, {line.meal}"
								aria-disabled={line.off ? 'true' : undefined}
								aria-describedby={line.off ? `off-${line.id}` : undefined}
								onclick={(event) => !line.off && askNext(line, event.currentTarget)}
								class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-sm font-medium text-background transition-opacity max-sm:w-full {line.off
									? 'opacity-50 cursor-not-allowed'
									: 'hover:opacity-90'}"
							>
								<Send size={16} />
								Prévenir les prochains
							</button>
							{#if line.off}
								<p id="off-{line.id}" class="mt-2 text-sm text-muted-foreground">{line.off}</p>
							{/if}
						</div>
					</div>

					<div class="table-frame">
					<ol>
						{#each line.people as person (person.id)}
							<li class={PERSON}>
								<span class="grid size-[2.125rem] place-items-center rounded-full bg-muted text-[0.9375rem] font-medium tabular-nums text-foreground">{person.rank ?? ''}</span>
								<div class="min-w-0">
									<h3 class="truncate text-[1.0625rem] leading-snug font-medium text-foreground">{person.name}</h3>
									<p class="truncate text-[0.9rem] leading-snug text-muted-foreground" title={person.email}>{person.email}</p>
									{#if person.phone}
										<a href={phoneLink(person.phone)} class="inline-flex min-h-11 items-center gap-1.5 text-[0.9rem] text-muted-foreground underline-offset-2 hover:underline lg:min-h-0">
											<Phone size={14} class="shrink-0" />
											{person.phone}
										</a>
									{/if}
								</div>
								<div class="col-start-2 min-w-0 text-[0.9rem] leading-snug xl:col-start-auto xl:text-[0.9375rem]">
									<p class="text-foreground">
										<span class="font-medium">{placesFr(person.quantity)}</span> · {person.says}
									</p>
									<p class="text-muted-foreground">{person.asked}</p>
								</div>
								<div class="col-start-2 flex flex-wrap items-center gap-2 max-xl:pt-1 max-sm:col-span-2 max-sm:col-start-1 xl:col-start-auto xl:justify-end">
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
											<span>Marquer <span class="max-sm:hidden">comme{' '}</span>prévenue</span>
										</RowAction>
									{/if}
									<button
										type="button"
										data-asks="delete"
										aria-label="Supprimer la demande de {person.name}"
										onclick={(event) => askDelete(person, event.currentTarget)}
										class="inline-flex items-center justify-center min-h-11 min-w-11 lg:min-h-9 lg:min-w-9 rounded-full text-red-700 dark:text-red-300 hover:bg-muted transition-colors"
									>
										<Trash2 size={16} />
									</button>
								</div>
							</li>
						{/each}
					</ol>
					</div>
				</section>
			{/each}
		</div>

		<button
			type="button"
			onclick={(event) => askDeleteExpired(event.currentTarget)}
			class="mt-8 inline-flex items-center gap-2 min-h-11 px-4 rounded-full bg-muted text-sm font-medium text-red-700 dark:text-red-300 hover:bg-foreground/10 transition-colors"
		>
			<Trash2 size={16} class="shrink-0" />
			Supprimer les demandes expirées et déjà prévenues
		</button>
	{/if}
</div>

<Question bind:this={question} />
