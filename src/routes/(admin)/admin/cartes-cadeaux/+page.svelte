<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll, goto } from '$app/navigation';
	import { Search, Gift, Plus } from '@lucide/svelte';
	import AmountField from '#lib/components/AmountField.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { ActionData, PageData } from './$types';
	import { emptyKeptText, keptText } from '#lib/utils/kept-text.svelte.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { formatGiftCardCode } from '#lib/utils/gift-card.ts';

	let { data }: { data: PageData; form: ActionData } = $props();
	const uid = $props.id();
	const toast = getToastContext();

	function formatDate(dateString: string | Date): string {
		return new Date(dateString).toLocaleDateString('fr-FR', {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		});
	}

	const statusOptions: { value: string; label: string }[] = [
		{ value: '', label: 'Toutes sauf annulées' },
		{ value: 'active', label: 'Actives' },
		{ value: 'used_up', label: 'Épuisées' },
		{ value: 'expired', label: 'Expirées' },
		{ value: 'cancelled', label: 'Annulées' },
		{ value: 'all', label: 'Toutes, annulées comprises' }
	];

	function cardStatus(card: PageData['cards'][number]): { label: string; classes: string } {
		if (card.status === 'cancelled')
			return { label: 'Annulée', classes: 'bg-muted text-muted-foreground' };
		if (card.expiresAt && new Date(card.expiresAt).getTime() <= Date.now())
			return { label: 'Expirée', classes: 'bg-muted text-muted-foreground' };
		if (card.balance <= 0)
			return { label: 'Épuisée', classes: 'bg-muted text-muted-foreground' };
		return { label: 'Active', classes: 'bg-foreground/10 text-foreground' };
	}

	// « Émettre une carte » : a modal, like the other « create » actions.
	let issueOpen = $state(false);
	let issuing = $state(false);
	let issueError = $state<string | null>(null);

	// Kept when the window is closed by accident: a personal message is not typed twice.
	const DRAFT = 'gift-card:new';
	const draft = keptText(DRAFT, () => ({
		amount: null as number | null,
		amountTyped: null as string | null,
		expiresAt: '',
		recipientFirstName: '',
		recipientLastName: '',
		recipientEmail: '',
		message: ''
	}));

	function openIssue() {
		issueError = null;
		issueOpen = true;
	}

	function cancelIssue() {
		emptyKeptText(DRAFT);
		issueOpen = false;
	}

	const issueEnhance = () => {
		issuing = true;
		issueError = null;
		return async ({ result }: { result: import('$app/forms').ActionResult }) => {
			issuing = false;
			if (result.type === 'success') {
				const code = (result.data as { issuedCode?: string } | undefined)?.issuedCode;
				issueOpen = false;
				emptyKeptText(DRAFT);
				toast.success('Carte émise', code ? `Carte ${code} : l'email de la carte a été mis en file d'attente.` : "L'email de la carte a été mis en file d'attente.");
				await refreshAll();
			} else if (result.type === 'failure') {
				issueError = (result.data as { issueError?: string } | undefined)?.issueError ?? 'Une erreur est survenue.';
			} else {
				issueError = 'Une erreur est survenue.';
			}
		};
	};
</script>

<svelte:head>
	<title>Cartes cadeaux — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<div class="mb-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-foreground">Cartes cadeaux</h1>
			<p class="text-sm text-muted-foreground mt-1">
				Chaque mouvement (réservation, porte, remboursement, ajustement) est inscrit dans le
				relevé de la carte : le solde vaut toujours le montant initial plus le relevé.
			</p>
		</div>
		<button
			type="button"
			onclick={openIssue}
			class="self-start inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors text-sm font-medium whitespace-nowrap"
		>
			<Plus size={16} />
			Émettre une carte
		</button>
	</div>

	<!-- Search and status filter -->
	<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
		<form action="/admin/cartes-cadeaux" method="get" class="flex flex-col sm:flex-row gap-4">
			<div class="flex-1">
				<label for="{uid}-search" class="block text-sm font-medium text-foreground-alt mb-1">Rechercher</label>
				<div class="relative">
					<Search size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<input
						id="{uid}-search"
						type="text"
						name="search"
						value={data.search}
						placeholder="Code, nom ou email…"
						class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					/>
				</div>
			</div>
			<div class="flex-1">
				<label for="{uid}-status" class="block text-sm font-medium text-foreground-alt mb-1">Statut</label>
				<select
					id="{uid}-status"
					name="status"
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				>
					{#each statusOptions as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</div>
			<div class="flex items-end">
				<button type="submit" class="px-4 py-2.5 border border-border-input rounded-lg text-sm text-foreground hover:bg-muted">Appliquer</button>
			</div>
		</form>
		<p class="mt-3 text-sm text-muted-foreground">
			{data.cards.length} carte{data.cards.length > 1 ? 's' : ''}
		</p>
	</div>

	{#if data.cards.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<Gift size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h3 class="text-xl font-semibold text-foreground mb-2">Aucune carte trouvée</h3>
			<p class="text-muted-foreground">Ajustez la recherche ou émettez une première carte.</p>
		</div>
	{:else}
		<div class="bg-background rounded-lg border border-border-card overflow-hidden">
			<div class="overflow-x-auto">
				<table class="w-full">
					<thead class="bg-muted border-b border-border-card">
						<tr>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Code</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Destinataire</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Statut</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Montant initial</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Solde</th>
							<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Expiration</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border-card">
						{#each data.cards as card (card.id)}
							<tr
								class="hover:bg-muted transition-colors cursor-pointer"
								onclick={(e) => {
									// The code is a real link (keyboard, middle-click): let it navigate alone.
									if ((e.target as HTMLElement).closest('a')) return;
									goto(`/admin/cartes-cadeaux/${card.id}`);
								}}
							>
								<td class="px-6 py-4">
									<a href="/admin/cartes-cadeaux/{card.id}" class="font-medium text-foreground hover:underline whitespace-nowrap">{formatGiftCardCode(card.code)}</a>
									<p class="text-xs text-muted-foreground">{card.origin === 'admin' ? 'Émise à la main' : 'Achat en ligne'}</p>
								</td>
								<td class="px-6 py-4 text-foreground">
									{card.recipientName ?? '—'}
									{#if card.recipientEmail}
										<p class="text-sm text-muted-foreground">{card.recipientEmail}</p>
									{/if}
								</td>
								<td class="px-6 py-4">
									<span class="inline-block px-2 py-0.5 rounded-full text-xs {cardStatus(card).classes}">{cardStatus(card).label}</span>
								</td>
								<td class="px-6 py-4 text-foreground">{formatCurrency(card.initialAmount, 'EUR', 'fr-FR')}</td>
								<td class="px-6 py-4 text-foreground">{formatCurrency(card.balance, 'EUR', 'fr-FR')}</td>
								<td class="px-6 py-4 text-foreground">{formatDate(card.expiresAt)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	{/if}
</div>

<Modal bind:isOpen={issueOpen} title="Émettre une carte" description="L'email de la carte part au destinataire dès l'émission." wide>
	<form action="?/issue" method="post" use:enhance={issueEnhance}>
		{#if issueError}
			<p class="mb-3 rounded-lg border border-border-card bg-muted/50 px-4 py-3 text-sm text-foreground" role="alert">{issueError}</p>
		{/if}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
			<div>
				<label for="{uid}-amount" class="block text-sm font-medium text-foreground-alt mb-1">Montant (€)</label>
				<AmountField
					id="{uid}-amount"
					name="amount"
					min={1}
					bind:value={draft.amount}
					bind:typed={draft.amountTyped}
					required
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
			</div>
			<div>
				<label for="{uid}-expiresAt" class="block text-sm font-medium text-foreground-alt mb-1">Expiration (facultatif)</label>
				<input
					id="{uid}-expiresAt"
					type="date"
					name="expiresAt"
					bind:value={draft.expiresAt}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
				<p class="mt-1 text-xs text-muted-foreground">Un an par défaut.</p>
			</div>
			<div class="grid grid-cols-2 gap-3">
				<div>
					<label for="{uid}-recipientFirstName" class="block text-sm font-medium text-foreground-alt mb-1">Prénom du destinataire</label>
					<input id="{uid}-recipientFirstName" type="text" name="recipientFirstName" bind:value={draft.recipientFirstName} required maxlength="100" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
				</div>
				<div>
					<label for="{uid}-recipientLastName" class="block text-sm font-medium text-foreground-alt mb-1">Nom <span class="text-muted-foreground font-normal">(facultatif)</span></label>
					<input id="{uid}-recipientLastName" type="text" name="recipientLastName" bind:value={draft.recipientLastName} maxlength="100" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
				</div>
			</div>
			<div>
				<label for="{uid}-recipientEmail" class="block text-sm font-medium text-foreground-alt mb-1">Email du destinataire</label>
				<input
					id="{uid}-recipientEmail"
					type="email"
					name="recipientEmail"
					bind:value={draft.recipientEmail}
					required
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				/>
			</div>
		</div>
		<div class="mt-4">
			<label for="{uid}-message" class="block text-sm font-medium text-foreground-alt mb-1">Message (facultatif)</label>
			<textarea
				id="{uid}-message"
				name="message"
				bind:value={draft.message}
				rows="3"
				class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
			></textarea>
		</div>
		<div class="flex justify-end gap-3 pt-4">
			<button
				type="button"
				onclick={cancelIssue}
				class="px-4 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium"
			>
				Annuler
			</button>
			<button
				type="submit"
				disabled={issuing}
				class="px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors text-sm font-medium disabled:opacity-50"
			>
				Émettre la carte
			</button>
		</div>
	</form>
</Modal>
