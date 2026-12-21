<script lang="ts">
	import { User, Mail, Phone, CheckCircle2, Clock, XCircle, AlertCircle, Filter, Calendar, Trash2, Send, Check, ChevronRight, Ticket } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';

	let { data }: { data: PageData } = $props();

	const toast = getToastContext();

	// Filter state
	let sessionFilter = $state(data.filters.session);
	let notifiedFilter = $state(data.filters.notified);

	// Selection state
	let selectedEntries = $state<Set<string>>(new Set());

	// Form state
	let form = $state<{
		success?: string;
		error?: string;
	} | undefined>();

	// Show toast on form changes
	$effect(() => {
		if (form?.success) {
			toast.success("Succès", form.success);
			form = undefined;
		}
	});

	$effect(() => {
		if (form?.error) {
			toast.error("Erreur", form.error);
			form = undefined;
		}
	});

	// Get status badge
	function getNotifiedBadge(notified: boolean) {
		return notified
			? { text: 'Notifié', class: 'bg-green-50 text-green-700', icon: CheckCircle2 }
			: { text: 'En attente', class: 'bg-yellow-50 text-yellow-700', icon: Clock };
	}

	// Build filter URL
	let filterUrl = $derived(() => {
		const params = new URLSearchParams();
		if (sessionFilter !== 'all') params.set('session', sessionFilter);
		if (notifiedFilter !== 'all') params.set('notified', notifiedFilter);
		return `?${params.toString()}`;
	});

	// Format date and time
	function formatDateTime(dateString: string): string {
		if (!dateString) return '-';
		return new Date(dateString).toLocaleString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatDate(dateString: string): string {
		if (!dateString) return '-';
		return new Date(dateString).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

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

	// Navigate with filters
	function applyFilters() {
		window.location.href = filterUrl();
	}

	// Get selected entry IDs for form submission
	function getSelectedIds() {
		return Array.from(selectedEntries);
	}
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
					bind:value={sessionFilter}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					<option value="all">Toutes les Sessions</option>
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
					bind:value={notifiedFilter}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					<option value="all">Tous les Statuts</option>
					<option value="pending">En attente de notification</option>
					<option value="notified">Déjà notifié</option>
				</select>
			</div>

			<!-- Apply Button -->
			<div class="flex items-end">
				<button
					onclick={applyFilters}
					class="w-full sm:w-auto px-6 py-2.5 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium text-sm inline-flex items-center justify-center gap-2"
				>
					<Filter size={16} />
					Appliquer les Filtres
				</button>
			</div>
		</div>

		<!-- Results count -->
		<div class="mt-3 text-sm text-muted-foreground">
			Affichage de {data.waitlistEntries.length} entrées
		</div>
	</div>

	{#if data.waitlistEntries.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<User size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h3 class="text-xl font-semibold text-foreground mb-2">
				Aucune entrée de liste d'attente trouvée
			</h3>
			<p class="text-muted-foreground">
				{#if sessionFilter !== 'all' || notifiedFilter !== 'all'}
					Essayez d'ajuster vos filtres
				{:else}
					Personne n'est sur la liste d'attente
				{/if}
			</p>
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
						<form method="POST" action="?/notify" use:enhance={({ formData, action, cancel }) => {
								// Add selected entry IDs to form data
								const ids = getSelectedIds();
								for (const id of ids) {
									formData.append('entryIds', id);
								}
								return async ({ result, update }) => {
									if (result.type === 'success' && result.data) {
										form = { success: (result.data as { message: string }).message };
										selectedEntries = new Set();
									} else if (result.type === 'failure' && result.data) {
										form = { error: (result.data as { error?: string }).error || 'Action échouée' };
									}
									update();
								};
							}}>
							<button
								type="submit"
								class="px-4 py-2 bg-background text-foreground rounded-lg hover:bg-muted transition-colors font-medium text-sm inline-flex items-center gap-2"
							>
								<Send size={16} />
								Notifier la Sélection
							</button>
						</form>

						<form method="POST" action="?/markNotified" use:enhance={({ formData, action, cancel }) => {
								const ids = getSelectedIds();
								for (const id of ids) {
									formData.append('entryIds', id);
								}
								return async ({ result, update }) => {
									if (result.type === 'success' && result.data) {
										form = { success: (result.data as { message: string }).message };
										selectedEntries = new Set();
									} else if (result.type === 'failure' && result.data) {
										form = { error: (result.data as { error?: string }).error || 'Action échouée' };
									}
									update();
								};
							}}>
							<button
								type="submit"
								class="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors font-medium text-sm inline-flex items-center gap-2"
							>
								<Check size={16} />
								Marquer comme Notifié
							</button>
						</form>

						<form method="POST" action="?/delete" use:enhance={({ formData, action, cancel }) => {
								if (!confirm(`Êtes-vous sûr de vouloir supprimer ${selectedEntries.size} entrées ?`)) {
									cancel();
								}
								const ids = getSelectedIds();
								for (const id of ids) {
									formData.append('entryIds', id);
								}
								return async ({ result, update }) => {
									if (result.type === 'success' && result.data) {
										form = { success: (result.data as { message: string }).message };
										selectedEntries = new Set();
									} else if (result.type === 'failure' && result.data) {
										form = { error: (result.data as { error?: string }).error || 'Action échouée' };
									}
									update();
								};
							}}>
							<button
								type="submit"
								class="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium text-sm inline-flex items-center gap-2"
							>
								<Trash2 size={16} />
								Supprimer la Sélection
							</button>
						</form>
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
									<div class="text-muted-foreground">{entry.session.title}</div>
									<div class="text-muted-foreground text-xs mt-1">
										{formatDate(entry.session.startTime)}
									</div>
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
								<h3 class="font-semibold text-foreground truncate">
									{entry.name}
								</h3>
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
			<h3 class="text-sm font-semibold text-foreground mb-3">Actions de Nettoyage</h3>
			<form method="POST" action="?/deleteExpired" use:enhance={({ formData, action, cancel }) => {
					if (!confirm('Êtes-vous sûr de vouloir supprimer toutes les entrées expirées qui ont déjà été notifiées ?')) {
						cancel();
					}
					return async ({ result, update }) => {
						if (result.type === 'success' && result.data) {
							form = { success: (result.data as { message: string }).message };
						} else if (result.type === 'failure' && result.data) {
							form = { error: (result.data as { error?: string }).error || 'Action échouée' };
						}
						update();
					};
				}}>
				<button
					type="submit"
					class="px-4 py-2 border border-red-300 text-red-700 rounded-lg hover:bg-red-50 transition-colors font-medium text-sm inline-flex items-center gap-2"
				>
					<Trash2 size={16} />
					Supprimer les Entrées Expirées et Notifiées
				</button>
			</form>
		</div>
	{/if}
</div>
