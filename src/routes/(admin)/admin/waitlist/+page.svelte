<script lang="ts">
	import { dateTime, PARIS, shortDate, wholeHours } from '#lib/utils/french-dates.ts';
	import { User, Mail, Phone, CheckCircle2, Clock, XCircle, AlertCircle, Calendar, Trash2, Send, Check, ChevronRight, Ticket } from '@lucide/svelte';
	import type { PageData } from './$types';
	import Question from '#lib/components/admin/Question.svelte';
	import RowAction from '#lib/components/admin/RowAction.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ResetFilters from '#lib/components/admin/ResetFilters.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { untrack } from 'svelte';

	let { data }: { data: PageData } = $props();

	// The two filters are in the address, and the server answers them.
	const list = listAddress();
	const filtered = $derived(Boolean(data.filters.session || data.filters.notified));
	const showAll = () => list.clear('session', 'notified');

	// Selection state
	let selectedEntries = $state<Set<string>>(new Set());

	// What was ticked and is filtered away must not be sent or removed unseen.
	const filterKey = $derived(`${data.filters.session} ${data.filters.notified}`);
	$effect.pre(() => {
		filterKey;
		untrack(() => (selectedEntries = new Set()));
	});

	// Get status badge
	function getNotifiedBadge(notified: boolean) {
		return notified
			? { text: 'Notifié', class: 'bg-green-50 text-green-700', icon: CheckCircle2 }
			: { text: 'En attente', class: 'bg-yellow-50 text-yellow-700', icon: Clock };
	}

	// Paris time: when somebody signed up, was told, or loses the place.
	const formatDateTime = (dateString: string) => (dateString ? dateTime(dateString, PARIS) : '-');
	const formatDate = (dateString: string) => (dateString ? shortDate(dateString, PARIS) : '-');

	// Check if entry is expired
	function isExpired(expiresAt: string): boolean {
		return new Date(expiresAt) < new Date();
	}

	// Toggle selection
	function toggleSelection(entryId: string) {
		if (selectedEntries.has(entryId)) {
			selectedEntries.delete(entryId);
		} else {
			selectedEntries.add(entryId);
		}
		selectedEntries = new Set(selectedEntries); // Trigger reactivity
	}

	// Toggle all selection
	function toggleAll() {
		if (selectedEntries.size === data.waitlistEntries.length) {
			selectedEntries = new Set();
		} else {
			selectedEntries = new Set(data.waitlistEntries.map(e => e.id));
		}
	}

	// Get selected entry IDs for form submission
	function getSelectedIds() {
		return Array.from(selectedEntries);
	}

	let question = $state<Question>();

	// The entries ticked at the click: the list may be read again before the answer.
	const askDelete = (from: EventTarget | null) =>
		question?.ask(
			{
				title: 'Supprimer les inscriptions sélectionnées ?',
				text: `${selectedEntries.size} inscription${selectedEntries.size > 1 ? 's' : ''} à la liste d’attente. Cette suppression est définitive.`,
				confirm: 'Supprimer les inscriptions',
				doing: 'Suppression…',
				action: '?/delete',
				fields: { entryIds: getSelectedIds() },
				done: () => (selectedEntries = new Set())
			},
			from
		);

	const askDeleteExpired = (from: EventTarget | null) =>
		question?.ask(
			{
				title: 'Supprimer les inscriptions expirées ?',
				text: 'Toutes les inscriptions expirées et déjà notifiées quittent la liste d’attente. Cette suppression est définitive.',
				confirm: 'Supprimer les inscriptions',
				doing: 'Suppression…',
				action: '?/deleteExpired'
			},
			from
		);
</script>

<svelte:head>
	<title>Liste d'Attente | Tableau de bord Admin</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="mb-8">
		<h1 class="text-3xl lg:text-4xl font-bold mb-2">Gestion de la Liste d'Attente</h1>
		<p class="text-muted-foreground">Gérer les entrées de la liste d'attente et les notifications</p>
	</div>

	<!-- Filters -->
	<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
		<div class="flex flex-col sm:flex-row gap-4">
			<!-- Session Filter -->
			<div class="flex-1">
				<label for="sessionFilter" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Session</label>
				<select
					id="sessionFilter"
					value={data.filters.session}
					onchange={(event) => list.choose({ session: event.currentTarget.value })}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					<option value="">Toutes les Sessions</option>
					{#each data.sessions as session}
						<option value={session.id}>{session.title}</option>
					{/each}
				</select>
			</div>

			<!-- Notified Filter -->
			<div class="flex-1">
				<label for="notifiedFilter" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Statut</label>
				<select
					id="notifiedFilter"
					value={data.filters.notified}
					onchange={(event) => list.choose({ notified: event.currentTarget.value })}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					<option value="">Tous les Statuts</option>
					<option value="pending">En attente de notification</option>
					<option value="notified">Déjà notifié</option>
				</select>
			</div>

		</div>

		<!-- Results count -->
		<div class="mt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground">
			<span>Affichage de {data.waitlistEntries.length} entrées</span>
			<ResetFilters shown={filtered} onreset={showAll} />
		</div>
	</div>

	{#if data.waitlistEntries.length === 0 && filtered}
		<NoResult onreset={showAll} />
	{:else if data.waitlistEntries.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<User size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">
				Aucune entrée de liste d'attente trouvée
			</h2>
			<p class="text-muted-foreground">Personne n'est sur la liste d'attente</p>
		</div>
	{:else}
		<!-- Bulk Actions -->
		{#if selectedEntries.size > 0}
			<div class="bg-foreground text-background rounded-lg p-4 mb-6">
				<div class="flex items-center justify-between flex-wrap gap-4">
					<div>
						<span class="font-semibold">{selectedEntries.size}</span> entrées sélectionnées
					</div>
					<div class="flex items-center gap-3 flex-wrap">
						<RowAction
							action="?/notify"
							fields={{ entryIds: getSelectedIds() }}
							says="once"
							doing="Envoi…"
							ondone={() => (selectedEntries = new Set())}
							class="px-4 py-2 bg-background text-foreground rounded-lg hover:bg-muted transition-colors font-medium text-sm inline-flex items-center gap-2"
						>
							<Send size={16} />
							Notifier la Sélection
						</RowAction>

						<RowAction
							action="?/markNotified"
							fields={{ entryIds: getSelectedIds() }}
							doing="Enregistrement…"
							ondone={() => (selectedEntries = new Set())}
							class="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors font-medium text-sm inline-flex items-center gap-2"
						>
							<Check size={16} />
							Marquer comme Notifié
						</RowAction>

						<button
							type="button"
							onclick={(event) => askDelete(event.currentTarget)}
							class="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm inline-flex items-center gap-2"
						>
							<Trash2 size={16} />
							Supprimer la Sélection
						</button>
					</div>
				</div>
			</div>
		{/if}

		<!-- Table view for desktop -->
		<div class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block">
			<table class="w-full">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-4 py-4 text-left w-12">
							<input
								type="checkbox"
								checked={selectedEntries.size === data.waitlistEntries.length}
								onchange={toggleAll}
								class="w-4 h-4 rounded border-border-input"
							/>
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Invité
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Événement/Session
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Quantité
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Statut
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Expiration
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Créé
						</th>
						<th class="px-6 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Actions
						</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.waitlistEntries as entry}
						{@const notifiedBadge = getNotifiedBadge(entry.notified)}
						{@const expired = isExpired(entry.expiresAt)}
						<tr class="hover:bg-muted transition-colors {expired ? 'bg-red-50' : ''}">
							<td class="px-4 py-4">
								<input
									type="checkbox"
									checked={selectedEntries.has(entry.id)}
									onchange={() => toggleSelection(entry.id)}
									class="w-4 h-4 rounded border-border-input"
								/>
							</td>
							<td class="px-6 py-4">
								<div class="flex items-center gap-3">
									<div class="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
										<User size={18} class="text-muted-foreground" />
									</div>
									<div>
										<div class="font-medium text-foreground">{entry.name}</div>
										<div class="text-sm text-muted-foreground flex items-center gap-1">
											<Mail size={12} />
											{entry.email}
										</div>
										{#if entry.phone}
											<div class="text-sm text-muted-foreground flex items-center gap-1">
												<Phone size={12} />
												{entry.phone}
											</div>
										{/if}
									</div>
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm">
									<div class="font-medium text-foreground">{entry.session.eventTitle}</div>
									<div class="text-muted-foreground">{wholeHours(entry.session.title)}</div>
									{#if entry.session.titled}
										<div class="text-muted-foreground text-xs mt-1">
											{shortDate(entry.session.startTime, entry.session.timeZone)}
										</div>
									{/if}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="flex items-center gap-2 text-foreground">
									<Ticket size={14} />
									<span class="font-medium">{entry.quantity}</span>
								</div>
							</td>
							<td class="px-6 py-4">
								<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium {notifiedBadge.class} rounded-full">
									{#if notifiedBadge.icon}
										<svelte:component this={notifiedBadge.icon} size={12} />
									{/if}
									{notifiedBadge.text}
								</span>
								{#if expired}
									<div class="text-xs text-red-600 mt-1">Expired</div>
								{/if}
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground-alt">
									{formatDateTime(entry.expiresAt)}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground-alt">
									{formatDateTime(entry.createdAt)}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="flex items-center justify-end gap-2">
									{#if entry.notified && entry.notifiedAt}
										<div class="text-xs text-muted-foreground" title="Notified at">
											{formatDateTime(entry.notifiedAt)}
										</div>
									{/if}
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Card view for mobile -->
		<div class="lg:hidden space-y-4">
			{#each data.waitlistEntries as entry}
				{@const notifiedBadge = getNotifiedBadge(entry.notified)}
				{@const expired = isExpired(entry.expiresAt)}
				<div class="bg-background rounded-lg border border-border-card p-4 {expired ? 'border-red-200' : ''}">
					<div class="flex items-start gap-3 mb-3">
						<input
							type="checkbox"
							checked={selectedEntries.has(entry.id)}
							onchange={() => toggleSelection(entry.id)}
							class="w-4 h-4 mt-1 rounded border-border-input flex-shrink-0"
						/>
						<div class="flex-1 min-w-0">
							<div class="flex items-start justify-between gap-2 mb-1">
								<h2 class="font-semibold text-foreground truncate">
									{entry.name}
								</h2>
								<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {notifiedBadge.class} rounded-full flex-shrink-0">
									{#if notifiedBadge.icon}
										<svelte:component this={notifiedBadge.icon} size={10} />
									{/if}
									{notifiedBadge.text}
								</span>
							</div>
							<p class="text-sm text-muted-foreground truncate">{entry.email}</p>
							{#if entry.phone}
								<p class="text-sm text-muted-foreground flex items-center gap-1">
									<Phone size={12} />
									{entry.phone}
								</p>
							{/if}
							{#if expired}
								<p class="text-sm text-red-600 mt-1">Expired</p>
							{/if}
						</div>
					</div>

					<div class="grid grid-cols-2 gap-3 mb-3">
						<div>
							<div class="text-xs text-muted-foreground">Event</div>
							<div class="text-sm font-medium text-foreground truncate">{entry.session.eventTitle}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Tickets</div>
							<div class="text-sm font-medium text-foreground">{entry.quantity}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Expires</div>
							<div class="text-sm text-foreground">{formatDate(entry.expiresAt)}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Created</div>
							<div class="text-sm text-foreground">{formatDate(entry.createdAt)}</div>
						</div>
					</div>

					{#if entry.notified && entry.notifiedAt}
						<div class="text-xs text-muted-foreground mb-3">
							Notified: {formatDateTime(entry.notifiedAt)}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	<!-- Cleanup Actions -->
	{#if data.waitlistEntries.length > 0}
		<div class="mt-6 bg-background rounded-lg border border-border-card p-4">
			<h2 class="text-sm font-semibold text-foreground mb-3">Actions de Nettoyage</h2>
			<button
				type="button"
				onclick={(event) => askDeleteExpired(event.currentTarget)}
				class="px-4 py-2 border border-red-300 text-red-700 rounded-lg hover:bg-red-50 transition-colors font-medium text-sm inline-flex items-center gap-2"
			>
				<Trash2 size={16} />
				Supprimer les Entrées Expirées et Notifiées
			</button>
		</div>
	{/if}
</div>

<Question bind:this={question} />
