<script lang="ts">
	import { Mail, CheckCircle2, Clock, XCircle, AlertCircle, Search, RotateCcw, Trash2, Eye, Filter, Calendar, Send, AlertTriangle } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { holdTab } from '#lib/actions/hold-tab.ts';

	let { data }: { data: PageData } = $props();

	const toast = getToastContext();

	// Filter state
	let statusFilter = $state(data.filters.status);
	let typeFilter = $state(data.filters.type);

	// Modal state for viewing email content
	let viewingEmail = $state<typeof data.emails[0] | null>(null);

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
	function getStatusBadge(status: string) {
		switch (status) {
			case 'sent':
				return { text: 'Envoyé', class: 'bg-green-50 text-green-700', icon: CheckCircle2 };
			case 'pending':
				return { text: 'En attente', class: 'bg-yellow-50 text-yellow-700', icon: Clock };
			case 'failed':
				return { text: 'Échoué', class: 'bg-red-50 text-red-700', icon: XCircle };
			default:
				return { text: status, class: 'bg-muted text-foreground-alt', icon: null };
		}
	}

	// Get type badge
	function getTypeBadge(type: string) {
		switch (type) {
			case 'ticket_confirmation':
				return { text: 'Confirmation de Billet', class: 'bg-blue-50 text-blue-700', icon: Mail };
			case 'contact_notification':
				return { text: 'Notification de Contact', class: 'bg-purple-50 text-purple-700', icon: Send };
			case 'event_reminder':
				return { text: 'Rappel d\'Événement', class: 'bg-orange-50 text-orange-700', icon: Calendar };
			case 'dispute_alert':
				return { text: 'Alerte Litige', class: 'bg-red-50 text-red-700', icon: AlertTriangle };
			default:
				return { text: type, class: 'bg-muted text-foreground-alt', icon: Mail };
		}
	}

	// Build filter URL
	let filterUrl = $derived(() => {
		const params = new URLSearchParams();
		if (statusFilter !== 'all') params.set('status', statusFilter);
		if (typeFilter !== 'all') params.set('type', typeFilter);
		return `?${params.toString()}`;
	});

	// Format date and time
	function formatDateTime(dateString: string | undefined): string {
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

	// Navigate with filters
	function applyFilters() {
		window.location.href = filterUrl();
	}

	// View email content
	function viewEmail(email: typeof data.emails[0]) {
		viewingEmail = email;
	}

	// Close modal
	function closeModal() {
		viewingEmail = null;
	}
</script>

<svelte:head>
	<title>File d'Attente Email | Tableau de bord Admin</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="mb-8">
		<h1 class="text-3xl lg:text-4xl font-bold mb-2">File d'Attente Email</h1>
		<p class="text-muted-foreground">Surveiller et gérer l'envoi des emails</p>
	</div>

	<!-- Filters -->
	<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
		<div class="flex flex-col sm:flex-row gap-4">
			<!-- Status Filter -->
			<div class="flex-1">
				<label for="statusFilter" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Statut</label>
				<select
					id="statusFilter"
					bind:value={statusFilter}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					<option value="all">Tous les Statuts</option>
					<option value="pending">En attente</option>
					<option value="sent">Envoyé</option>
					<option value="failed">Échoué</option>
				</select>
			</div>

			<!-- Type Filter -->
			<div class="flex-1">
				<label for="typeFilter" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par Type</label>
				<select
					id="typeFilter"
					bind:value={typeFilter}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					<option value="all">Tous les Types</option>
					<option value="ticket_confirmation">Confirmation de Billet</option>
					<option value="contact_notification">Notification de Contact</option>
					<option value="event_reminder">Rappel d'Événement</option>
					<option value="dispute_alert">Alerte Litige</option>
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
			Affichage de {data.emails.length} emails
		</div>
	</div>

	{#if data.emails.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<Mail size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">
				Aucun email trouvé
			</h2>
			<p class="text-muted-foreground">
				{#if statusFilter !== 'all' || typeFilter !== 'all'}
					Essayez d'ajuster vos filtres
				{:else}
					Aucun email dans la file d'attente
				{/if}
			</p>
		</div>
	{:else}
		<!-- Table view for desktop -->
		<div class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block">
			<table class="w-full">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Type
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Destinataire
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Sujet
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Statut
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Tentatives
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Créé
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Envoyé
						</th>
						<th class="px-6 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Actions
						</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.emails as email}
						{@const statusBadge = getStatusBadge(email.status)}
						{@const typeBadge = getTypeBadge(email.type)}
						<tr class="hover:bg-muted transition-colors">
							<td class="px-6 py-4">
								<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium {typeBadge.class} rounded-full">
									{typeBadge.text}
								</span>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground">{email.recipient}</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground truncate max-w-xs" title={email.subject}>
									{email.subject}
								</div>
							</td>
							<td class="px-6 py-4">
								<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium {statusBadge.class} rounded-full">
									{#if statusBadge.icon}
										<svelte:component this={statusBadge.icon} size={12} />
									{/if}
									{statusBadge.text}
								</span>
								{#if email.lastError}
									<div class="text-xs text-red-600 mt-1 truncate max-w-xs" title={email.lastError}>
										{email.lastError}
									</div>
								{/if}
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground">
									{email.attempts} / {email.maxAttempts}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground-alt">
									{formatDateTime(email.createdAt)}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="text-sm text-foreground-alt">
									{formatDateTime(email.sentAt)}
								</div>
							</td>
							<td class="px-6 py-4">
								<div class="flex items-center justify-end gap-2">
									<button
										onclick={() => viewEmail(email)}
										class="p-2 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
										title="View Content"
									>
										<Eye size={18} />
									</button>
									{#if email.status === 'failed'}
										<form method="POST" action="?/retry" use:enhance={({ formData, action, cancel }) => {
												return async ({ result, update }) => {
													if (result.type === 'success' && result.data) {
														form = { success: (result.data as { message: string }).message };
													} else if (result.type === 'failure' && result.data) {
														form = { error: (result.data as { error?: string }).error || 'Action failed' };
													}
													update();
												};
											}}>
											<input type="hidden" name="emailId" value={email.id} />
											<button
												type="submit"
												class="p-2 text-foreground-alt hover:text-green-600 hover:bg-green-50 rounded-lg transition-colors"
												title="Retry"
											>
												<RotateCcw size={18} />
											</button>
										</form>
									{/if}
									<form method="POST" action="?/delete" use:enhance={({ formData, action, cancel }) => {
											if (!confirm('Are you sure you want to delete this email?')) {
												cancel();
											}
											return async ({ result, update }) => {
												if (result.type === 'success' && result.data) {
													form = { success: (result.data as { message: string }).message };
												} else if (result.type === 'failure' && result.data) {
													form = { error: (result.data as { error?: string }).error || 'Action failed' };
												}
												update();
											};
										}}>
										<input type="hidden" name="emailId" value={email.id} />
										<button
											type="submit"
											class="p-2 text-foreground-alt hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
											title="Delete"
										>
											<Trash2 size={18} />
										</button>
									</form>
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Card view for mobile -->
		<div class="lg:hidden space-y-4">
			{#each data.emails as email}
				{@const statusBadge = getStatusBadge(email.status)}
				{@const typeBadge = getTypeBadge(email.type)}
				<div class="bg-background rounded-lg border border-border-card p-4">
					<div class="flex items-start justify-between mb-3">
						<div>
							<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {typeBadge.class} rounded-full">
								{typeBadge.text}
							</span>
						</div>
						<span class="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium {statusBadge.class} rounded-full">
							{#if statusBadge.icon}
								<svelte:component this={statusBadge.icon} size={10} />
							{/if}
							{statusBadge.text}
						</span>
					</div>

					<div class="space-y-2 mb-3">
						<div>
							<div class="text-xs text-muted-foreground">Destinataire</div>
							<div class="text-sm font-medium text-foreground">{email.recipient}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Sujet</div>
							<div class="text-sm text-foreground truncate">{email.subject}</div>
						</div>
						<div>
							<div class="text-xs text-muted-foreground">Tentatives</div>
							<div class="text-sm text-foreground">{email.attempts} / {email.maxAttempts}</div>
						</div>
						{#if email.lastError}
							<div>
								<div class="text-xs text-muted-foreground">Erreur</div>
								<div class="text-sm text-red-600 truncate">{email.lastError}</div>
							</div>
						{/if}
					</div>

					<div class="flex items-center justify-between pt-3 border-t border-border-card">
						<div class="text-xs text-muted-foreground">
							{formatDateTime(email.createdAt)}
						</div>
						<div class="flex items-center gap-2">
							<button
								onclick={() => viewEmail(email)}
								class="p-2 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
								title="View Content"
							>
								<Eye size={16} />
							</button>
							{#if email.status === 'failed'}
								<form method="POST" action="?/retry" use:enhance={({ formData, action, cancel }) => {
										return async ({ result, update }) => {
											if (result.type === 'success' && result.data) {
												form = { success: (result.data as { message: string }).message };
											} else if (result.type === 'failure' && result.data) {
												form = { error: (result.data as { error?: string }).error || 'Action failed' };
											}
											update();
										};
									}}>
									<input type="hidden" name="emailId" value={email.id} />
									<button
										type="submit"
										class="p-2 text-foreground-alt hover:text-green-600 hover:bg-green-50 rounded-lg transition-colors"
										title="Retry"
									>
										<RotateCcw size={16} />
									</button>
								</form>
							{/if}
							<form method="POST" action="?/delete" use:enhance={({ formData, action, cancel }) => {
									if (!confirm('Are you sure you want to delete this email?')) {
										cancel();
									}
									return async ({ result, update }) => {
										if (result.type === 'success' && result.data) {
											form = { success: (result.data as { message: string }).message };
										} else if (result.type === 'failure' && result.data) {
											form = { error: (result.data as { error?: string }).error || 'Action failed' };
										}
										update();
									};
								}}>
								<input type="hidden" name="emailId" value={email.id} />
								<button
									type="submit"
									class="p-2 text-foreground-alt hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
									title="Delete"
								>
									<Trash2 size={16} />
								</button>
							</form>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Bulk Actions -->
	{#if data.emails.length > 0}
		<div class="mt-6 bg-background rounded-lg border border-border-card p-4">
			<h2 class="text-sm font-semibold text-foreground mb-3">Actions Groupées</h2>
			<form method="POST" action="?/deleteOld" use:enhance={({ formData, action, cancel }) => {
					if (!confirm('Êtes-vous sûr de vouloir supprimer tous les emails envoyés de plus de 30 jours ?')) {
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
					Supprimer les Anciens Emails Envoyés (30+ jours)
				</button>
			</form>
		</div>
	{/if}
</div>

<!-- Email Content Modal -->
{#if viewingEmail}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black bg-opacity-50" onclick={closeModal}>
		<div
			class="bg-background rounded-lg max-w-3xl w-full max-h-[90vh] overflow-hidden outline-none"
			onclick={(e) => e.stopPropagation()}
			{@attach holdTab}
			{@attach (node: HTMLElement) => node.focus()}
			role="dialog"
			aria-modal="true"
			aria-label="Contenu de l'Email"
			tabindex="-1"
		>
			<div class="flex items-center justify-between p-6 border-b border-border-card">
				<h2 class="text-xl font-semibold text-foreground">Contenu de l'Email</h2>
				<button
					onclick={closeModal}
					class="p-2 text-foreground-alt hover:text-foreground hover:bg-muted rounded-lg transition-colors"
				>
					<XCircle size={24} />
				</button>
			</div>
			<div class="p-6 overflow-y-auto max-h-[calc(90vh-100px)]">
				<div class="space-y-4">
					<div>
						<div class="text-sm font-medium text-foreground-alt">Type</div>
						<div class="text-foreground">{viewingEmail.type}</div>
					</div>
					<div>
						<div class="text-sm font-medium text-foreground-alt">Destinataire</div>
						<div class="text-foreground">{viewingEmail.recipient}</div>
					</div>
					<div>
						<div class="text-sm font-medium text-foreground-alt">Sujet</div>
						<div class="text-foreground">{viewingEmail.subject}</div>
					</div>
					<div>
						<div class="text-sm font-medium text-foreground-alt">Statut</div>
						<div class="text-foreground capitalize">{viewingEmail.status}</div>
					</div>
					{#if viewingEmail.lastError}
						<div>
							<div class="text-sm font-medium text-foreground-alt">Dernière Erreur</div>
							<div class="text-red-600">{viewingEmail.lastError}</div>
						</div>
					{/if}
					<div>
						<div class="text-sm font-medium text-foreground-alt mb-2">Aperçu HTML</div>
						<div class="bg-muted rounded-lg p-4 border border-border-card">
							<iframe class="w-full h-64 border-0" title="Aperçu de l’email" tabindex="-1" srcdoc={viewingEmail.htmlBody}></iframe>
						</div>
					</div>
					<div>
						<div class="text-sm font-medium text-foreground-alt mb-2">Contenu Texte</div>
						<pre class="bg-foreground text-muted-foreground rounded-lg p-4 overflow-x-auto text-sm">{viewingEmail.textBody}</pre>
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
