<script lang="ts">
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import { goto } from '$app/navigation';
	import { Inbox } from '@lucide/svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ResetFilters from '#lib/components/admin/ResetFilters.svelte';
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
		new: 'bg-blue-100 text-blue-800',
		discussing: 'bg-amber-100 text-amber-800',
		quote_sent: 'bg-purple-100 text-purple-800',
		confirmed: 'bg-green-100 text-green-800',
		lost: 'bg-red-100 text-red-800'
	};

	const formatDate = (date: Date) => dateTime(new Date(date), PARIS);
</script>

<svelte:head>
	<title>Demandes — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<div class="mb-6">
		<h1 class="text-2xl font-semibold text-foreground">Demandes</h1>
		<p class="text-sm text-muted-foreground mt-1">
			Tous les messages du formulaire de contact : cherchez, filtrez et triez.
		</p>
	</div>

	<!-- Filters -->
	<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
		<div class="flex flex-col gap-4">
			<div class="flex flex-col sm:flex-row gap-4">
				<div class="flex-1">
					<label for="{uid}-search" class="block text-sm font-medium text-foreground-alt mb-1">Recherche</label>
					<input
						id="{uid}-search"
						type="search"
						bind:value={list.typed.search}
						placeholder="Nom, email, société, message"
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					/>
				</div>
			</div>
			<div class="grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:gap-4">
				<div class="flex-1">
					<label for="{uid}-type" class="block text-sm font-medium text-foreground-alt mb-1">Type</label>
					<select
						id="{uid}-type"
						value={data.inquiryType}
						onchange={(event) => list.choose({ type: event.currentTarget.value })}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					>
						<option value="">Tous les types</option>
						{#each Object.entries(typeLabels) as [value, label] (value)}
							<option value={value}>{label}</option>
						{/each}
					</select>
				</div>
				<div class="flex-1">
					<label for="{uid}-status" class="block text-sm font-medium text-foreground-alt mb-1">Statut</label>
					<select
						id="{uid}-status"
						value={data.status}
						onchange={(event) => list.choose({ status: event.currentTarget.value })}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					>
						<option value="">Tous les statuts</option>
						{#each Object.entries(statusLabels) as [value, label] (value)}
							<option value={value}>{label}</option>
						{/each}
					</select>
				</div>
				<div class="flex-1">
					<label for="{uid}-period" class="block text-sm font-medium text-foreground-alt mb-1">Période reçue</label>
					<select
						id="{uid}-period"
						value={data.period}
						onchange={(event) => {
							const period = event.currentTarget.value;
							// The two dates belong to the custom period.
							list.choose(period === 'custom' ? { period } : { period, from: '', to: '' });
						}}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					>
						<option value="">Toutes les dates</option>
						<option value="today">Aujourd'hui</option>
						<option value="7d">7 derniers jours</option>
						<option value="30d">30 derniers jours</option>
						<option value="custom">Personnalisée</option>
					</select>
				</div>
			</div>
			{#if data.period === 'custom'}
				<div class="grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:gap-4">
					<div class="flex-1">
						<label for="{uid}-from" class="block text-sm font-medium text-foreground-alt mb-1">Du</label>
						<input
							id="{uid}-from"
							type="date"
							bind:value={list.typed.from}
							class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
						/>
					</div>
					<div class="flex-1">
						<label for="{uid}-to" class="block text-sm font-medium text-foreground-alt mb-1">Au</label>
						<input
							id="{uid}-to"
							type="date"
							bind:value={list.typed.to}
							class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
						/>
					</div>
				</div>
			{/if}
			<div class="grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:gap-4">
				<div class="flex-1">
					<label for="{uid}-linked" class="block text-sm font-medium text-foreground-alt mb-1">Liée à un événement</label>
					<select
						id="{uid}-linked"
						value={data.linked}
						onchange={(event) => list.choose({ linked: event.currentTarget.value })}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					>
						<option value="">Toutes</option>
						<option value="yes">Oui</option>
						<option value="no">Non</option>
					</select>
				</div>
				<div class="flex-1">
					<label for="{uid}-sort" class="block text-sm font-medium text-foreground-alt mb-1">Tri</label>
					<select
						id="{uid}-sort"
						value={data.sort}
						onchange={(event) => list.choose({ sort: event.currentTarget.value })}
						class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					>
						<option value="">Plus récentes</option>
						<option value="oldest">Plus anciennes</option>
						<option value="modified">Dernières modifiées</option>
					</select>
				</div>
			</div>
		</div>
		<div class="mt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground">
			<p>{data.demandes.length} demande{data.demandes.length > 1 ? 's' : ''}</p>
			<ResetFilters shown={data.filtered} onreset={showAll} />
		</div>
	</div>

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
								onclick={() => goto(`/admin/demandes/${demande.id}`)}
							>
								<td class="px-6 py-4 text-sm text-foreground">{formatDate(demande.createdAt)}</td>
								<td class="px-6 py-4">
									<p class="text-sm font-medium text-foreground">{demande.name}</p>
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
				<a
					href="/admin/demandes/{demande.id}"
					class="block bg-background rounded-lg border border-border-card p-4 hover:bg-muted/50"
				>
					<div class="flex items-start justify-between gap-2">
						<div>
							<p class="text-sm font-medium text-foreground">{demande.name}</p>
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
				</a>
			{/each}
		</div>
	{/if}
</div>
