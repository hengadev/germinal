<script lang="ts">
	import { columnsOf } from '#lib/utils/table-head.ts';
	import { requestBadge } from '#lib/utils/status-looks.ts';
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import { Inbox } from '@lucide/svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import type { PageData } from './$types';
	import type { ContactSubmission } from '#lib/types/contact.ts';

	let { data }: { data: PageData } = $props();
	const uid = $props.id();

	// Everything chosen is in the address, and the server answers it.
	const list = listAddress({ typed: ['search', 'from', 'to'] });
	const showAll = () => list.clear('type', 'status', 'period', 'linked');

	const typeLabels: Record<string, string> = {
		collaboration: 'Collaboration',
		new_project: 'Nouveau projet',
		join_roster: 'Rejoindre la liste',
		private_event: 'Privatisation',
		other: 'Autre'
	};

	const statusLabels: Record<string, string> = Object.fromEntries(
		['new', 'discussing', 'quote_sent', 'confirmed', 'lost'].map((status) => [status, requestBadge(status).text])
	);

	// A phone: the name over what is asked, then where it stands. A computer: the email under the
	// name, and the day it was last changed from 1280 px.
	const LINE =
		'relative grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 transition-colors hover:bg-muted/50 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_9rem] lg:gap-x-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_16rem_9rem]';

	const fieldClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';

	const formatDate = (date: Date) => dateTime(new Date(date), PARIS);
</script>

<svelte:head>
	<title>Demandes · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-3 lg:py-8">
	<div class="mb-2 lg:mb-6">
		<h1 class="text-2xl font-semibold text-foreground">Demandes</h1>
		<p class="text-sm text-muted-foreground mt-1">
			<span class="lg:hidden">Messages du formulaire de contact.</span>
			<span class="hidden lg:inline">Tous les messages du formulaire de contact : cherchez, filtrez et triez.</span>
		</p>
	</div>

	<ListFilters
		active={[data.inquiryType, data.status, data.period, data.linked].filter(Boolean).length}
		results={data.demandes.length}
		filtered={data.filtered}
		onreset={showAll}
	>
		{#snippet search(id)}
			<div class="min-w-0 flex-1 lg:basis-full">
				<label for="{id}-search" class="sr-only lg:not-sr-only lg:mb-1 lg:block text-sm font-medium text-foreground-alt">Recherche</label>
				<input
					id="{id}-search"
					type="search"
					bind:value={list.typed.search}
					placeholder="Nom, email, société, message"
					class={fieldClass}
				/>
			</div>
		{/snippet}
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1 lg:min-w-40">
				<label for="{id}-type" class="block text-sm font-medium text-foreground-alt mb-1">Type</label>
				<select
					id="{id}-type"
					value={data.inquiryType}
					onchange={(event) => list.choose({ type: event.currentTarget.value })}
					class={fieldClass}
				>
					<option value="">Tous les types</option>
					{#each Object.entries(typeLabels) as [value, label] (value)}
						<option value={value}>{label}</option>
					{/each}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1 lg:min-w-40">
				<label for="{id}-status" class="block text-sm font-medium text-foreground-alt mb-1">Statut</label>
				<select
					id="{id}-status"
					value={data.status}
					onchange={(event) => list.choose({ status: event.currentTarget.value })}
					class={fieldClass}
				>
					<option value="">Tous les statuts</option>
					{#each Object.entries(statusLabels) as [value, label] (value)}
						<option value={value}>{label}</option>
					{/each}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1 lg:min-w-40">
				<label for="{id}-period" class="block text-sm font-medium text-foreground-alt mb-1">Période reçue</label>
				<select
					id="{id}-period"
					value={data.period}
					onchange={(event) => {
						const period = event.currentTarget.value;
						// The two dates belong to the custom period.
						list.choose(period === 'custom' ? { period } : { period, from: '', to: '' });
					}}
					class={fieldClass}
				>
					<option value="">Toutes les dates</option>
					<option value="today">Aujourd'hui</option>
					<option value="7d">7 derniers jours</option>
					<option value="30d">30 derniers jours</option>
					<option value="custom">Personnalisée</option>
				</select>
			</div>
			{#if data.period === 'custom'}
				<div class="min-w-0 lg:flex-1 lg:min-w-40">
					<label for="{id}-from" class="block text-sm font-medium text-foreground-alt mb-1">Du</label>
					<input
						id="{id}-from"
						type="date"
						bind:value={list.typed.from}
						class={fieldClass}
					/>
				</div>
				<div class="min-w-0 lg:flex-1 lg:min-w-40">
					<label for="{id}-to" class="block text-sm font-medium text-foreground-alt mb-1">Au</label>
					<input
						id="{id}-to"
						type="date"
						bind:value={list.typed.to}
						class={fieldClass}
					/>
				</div>
			{/if}
			<div class="min-w-0 lg:flex-1 lg:min-w-40">
				<label for="{id}-linked" class="block text-sm font-medium text-foreground-alt mb-1">Liée à un événement</label>
				<select
					id="{id}-linked"
					value={data.linked}
					onchange={(event) => list.choose({ linked: event.currentTarget.value })}
					class={fieldClass}
				>
					<option value="">Toutes</option>
					<option value="yes">Oui</option>
					<option value="no">Non</option>
				</select>
			</div>
			<div class="min-w-0 lg:flex-1 lg:min-w-40">
				<label for="{id}-sort" class="block text-sm font-medium text-foreground-alt mb-1">Tri</label>
				<select
					id="{id}-sort"
					value={data.sort}
					onchange={(event) => list.choose({ sort: event.currentTarget.value })}
					class={fieldClass}
				>
					<option value="">Plus récentes</option>
					<option value="oldest">Plus anciennes</option>
					<option value="modified">Dernières modifiées</option>
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<p>{data.demandes.length} demande{data.demandes.length > 1 ? 's' : ''}</p>
		{/snippet}
	</ListFilters>

	{#if data.demandes.length === 0 && data.filtered}
		<NoResult onreset={showAll} />
	{:else if data.demandes.length === 0}
		<div class="rounded-[1.625rem] bg-muted p-12 text-center">
			<Inbox size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">Aucune demande</h2>
			<p class="text-muted-foreground">Aucun message n’a encore été reçu.</p>
		</div>
	{:else}
		<!-- One line a request, the same at every width: who, what they ask and when, then where it
		     stands. The name is the link, and the whole line answers to a click. -->
		<div class="table-frame">
		<div class="table-head {columnsOf(LINE)}" aria-hidden="true">
			<span>Demande</span>
			<span>Type</span>
			<span class="max-xl:hidden">Modifiée le</span>
			<span class="text-right">État</span>
		</div>
		<ul>
			{#each data.demandes as demande (demande.id)}
				{@const open = demande.status === 'new' || demande.status === 'discussing' || demande.status === 'quote_sent'}
				<li class={LINE}>
					<p class="min-w-0 text-[1.0625rem] leading-snug font-medium text-foreground">
						<a
							href="/admin/demandes/{demande.id}"
							class="block truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-foreground"
						>{demande.name}</a>
					</p>
					<p class="col-start-1 truncate text-[0.9rem] leading-snug text-muted-foreground max-lg:hidden" title={demande.email}>{demande.email}</p>
					<p class="col-start-1 truncate text-[0.9rem] leading-snug text-muted-foreground lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:text-[0.9375rem] lg:whitespace-normal">
						<span class="note lg:block lg:text-foreground">{typeLabels[demande.inquiryType] ?? demande.inquiryType}</span>
						<span class="note lg:block">Reçue le {formatDate(demande.createdAt)}</span>
					</p>
					<p class="col-start-3 row-span-2 row-start-1 text-[0.9375rem] text-muted-foreground max-xl:hidden">
						<span class="sr-only">Modifiée le{' '}</span>{formatDate(demande.updatedAt)}
					</p>
					<!-- What still waits for an answer is in ink; a new one, in bold. -->
					<p class="col-start-2 row-span-2 row-start-1 text-right lg:col-start-3 xl:col-start-4">
						<span class="pill {demande.status === 'new' ? 'pill-ink font-semibold' : open ? 'pill-ink' : 'pill-soft'}">
							{statusLabels[demande.status] ?? demande.status}
						</span>
					</p>
				</li>
			{/each}
		</ul>
		</div>
	{/if}
</div>

<style>
	/* On a phone, a dot between what is asked and when; on a computer each has its line. */
	@media (max-width: 63.999rem) {
		.note:not(:last-child)::after {
			content: '·';
			margin-inline: 0.45em 0.2em;
		}
	}
</style>
