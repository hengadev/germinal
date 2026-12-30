<script lang="ts">
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import { goto } from '$app/navigation';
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

	const statusLabels: Record<string, string> = {
		new: 'Nouvelle',
		discussing: 'En discussion',
		quote_sent: 'Devis envoyé',
		confirmed: 'Confirmée',
		lost: 'Perdue'
	};

	const statusClasses: Record<string, string> = {
		new: 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300',
		discussing: 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300',
		quote_sent: 'bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300',
		confirmed: 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-300',
		lost: 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300'
	};

	const fieldClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';

	const formatDate = (date: Date) => dateTime(new Date(date), PARIS);
</script>

<svelte:head>
	<title>Demandes — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<div class="mb-4 lg:mb-6">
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
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<Inbox size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">Aucune demande</h2>
			<p class="text-muted-foreground">Aucun message n’a encore été reçu.</p>
		</div>
	{:else}
		<div class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block">
			<div class="overflow-x-auto">
				<table class="w-full">
					<thead class="bg-muted border-b border-border-card">
						<tr>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Reçu le</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Expéditeur</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Type</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Statut</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Modifiée le</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border-card">
						{#each data.demandes as demande (demande.id)}
							<tr
								class="hover:bg-muted transition-colors cursor-pointer"
								onclick={(event) => {
									// The link of the name does its own thing.
									if (!(event.target as Element).closest('a')) goto(`/admin/demandes/${demande.id}`);
								}}
							>
								<td class="px-6 py-4 text-sm text-foreground">{formatDate(demande.createdAt)}</td>
								<td class="px-6 py-4">
									<a href="/admin/demandes/{demande.id}" class="text-sm font-medium text-foreground hover:underline">{demande.name}</a>
									<p class="text-xs text-muted-foreground">{demande.email}</p>
								</td>
								<td class="px-6 py-4 text-sm text-foreground-alt">{typeLabels[demande.inquiryType] ?? demande.inquiryType}</td>
								<td class="px-6 py-4">
									<span class="inline-flex px-2 py-1 text-xs font-semibold rounded-full {statusClasses[demande.status] ?? ''}">
										{statusLabels[demande.status] ?? demande.status}
									</span>
								</td>
								<td class="px-6 py-4 text-sm text-foreground-alt">{formatDate(demande.updatedAt)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>

		<!-- Card list for mobile -->
		<div class="lg:hidden grid gap-4">
			{#each data.demandes as demande (demande.id)}
				<!-- The name is the link, and the whole card answers to a tap. -->
				<div class="relative bg-background rounded-lg border border-border-card p-4 hover:bg-muted/50">
					<div class="flex items-start justify-between gap-2">
						<div>
							<a href="/admin/demandes/{demande.id}" class="text-sm font-medium text-foreground after:absolute after:inset-0 after:rounded-lg">{demande.name}</a>
							<p class="text-xs text-muted-foreground">{demande.email}</p>
						</div>
						<span class="inline-flex shrink-0 px-2 py-1 text-xs font-semibold rounded-full {statusClasses[demande.status] ?? ''}">
							{statusLabels[demande.status] ?? demande.status}
						</span>
					</div>
					<div class="mt-2 flex items-center justify-between gap-2">
						<span class="text-xs text-foreground-alt">{typeLabels[demande.inquiryType] ?? demande.inquiryType}</span>
						<span class="text-xs text-muted-foreground">Reçue le {formatDate(demande.createdAt)}</span>
					</div>
					<div class="mt-1 flex items-center justify-end">
						<span class="text-xs text-muted-foreground">Modifiée le {formatDate(demande.updatedAt)}</span>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
