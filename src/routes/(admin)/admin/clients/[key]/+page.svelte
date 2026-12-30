<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { dateTime, PARIS, shortDate } from '#lib/utils/french-dates.ts';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import { guardForm } from '#lib/utils/leave-guard.svelte.ts';
	import { typedFields } from '#lib/utils/typed-fields.svelte.ts';
	import { CheckCircle, Tag, Trash2 } from '@lucide/svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import type { ActionData, PageData } from './$types';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { phoneLink } from '#lib/utils/phone.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const uid = $props.id();

	const guest = $derived(data.guest);

	const formatDate = (dateString: string) => shortDate(dateString, PARIS);

	const CONTACT = 'inline-flex min-h-11 items-center text-foreground-alt underline underline-offset-2 hover:text-foreground lg:min-h-8';

	function eventTitle(reservation: PageData['guest']['reservations'][number]): string {
		return reservation.eventTitleFr || reservation.eventTitleEn || '';
	}

	const formatDateTime = (value: string | Date) => dateTime(new Date(value), PARIS);

	// The note and the tags as typed: a suggestion can be added to them.
	const fields = typedFields(
		() => data.guest.email,
		() => ({ note: data.guest.notes?.note ?? '', tags: (data.guest.tags ?? []).join(', ') }),
		untrack(() => ({
			// Without JavaScript, a refused form comes back with what was typed.
			typed: {
				note: form?.note ?? data.guest.notes?.note ?? '',
				tags: (form?.tags ?? data.guest.tags ?? []).join(', ')
			},
			error: form?.error,
			saved: !!form?.success
		}))
	);
	const guard = guardForm(() => fields.dirty);

	const typedTags = $derived(fields.values.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean));
	const unusedSuggestions = $derived(data.tagSuggestions.filter((t) => !typedTags.includes(t.toLowerCase())));

	function addTag(tag: string) {
		const current = fields.values.tags.split(',').map((t) => t.trim()).filter(Boolean);
		fields.values.tags = [...current, tag].join(', ');
		fields.typing();
	}

	const statusLabels: Record<string, string> = {
		confirmed: 'Confirmée',
		pending: 'En attente',
		cancelled: 'Annulée',
		expired: 'Expirée'
	};

	// RGPD erasure request (issue 055), behind a confirmation dialog.
	let eraseModalOpen = $state(false);
	const erase = sending({
		says: 'button',
		reason: (answer) => answer.eraseError ?? answer.error,
		// The page leaves with the client's data: a note left on it is not asked about.
		leaving: (location) => {
			if (!location.startsWith('/login')) fields.letGo();
		}
	});
</script>

<svelte:head>
	<title>{guest.name} — Clients — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<BackLink href="/admin/clients" />

	<div class="mb-6">
		<h1 class="text-2xl font-semibold text-foreground">{guest.name}</h1>
		<!-- One tap writes or calls: each link is high enough for a finger. -->
		<p class="flex flex-wrap gap-x-4 text-sm">
			<a href="mailto:{guest.email}" class="{CONTACT} break-all">{guest.email}</a>
			{#if guest.phone}
				<a href={phoneLink(guest.phone)} class={CONTACT}>{guest.phone}</a>
			{/if}
		</p>
	</div>

	<!-- Totals -->
	<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
		<dl class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
			<div>
				<dt class="text-muted-foreground">Visites</dt>
				<dd class="font-semibold text-foreground">{guest.visits}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Personnes arrivées</dt>
				<dd class="font-semibold text-foreground">{guest.guestsArrived}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">No-shows</dt>
				<dd class="font-semibold text-foreground">{guest.noShows}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Payé</dt>
				<dd class="font-semibold text-foreground">
					{#if guest.amounts.length === 0}
						—
					{:else}
						{#each guest.amounts as amount (amount.currency)}
							<div>{formatCurrency(amount.amount, amount.currency, 'fr-FR')}</div>
						{/each}
					{/if}
				</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Dernière visite</dt>
				<dd class="font-semibold text-foreground">{guest.lastVisit ? shortDate(guest.lastVisit, guest.lastVisitTimeZone) : '—'}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">À venir</dt>
				<dd class="font-semibold text-foreground">{guest.upcoming}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Newsletter</dt>
				<dd class="font-semibold text-foreground">
					{#if guest.newsletter === null}
						—
					{:else if guest.newsletter.subscribed}
						Reçoit les événements{#if guest.newsletter.since}<span class="block text-xs font-normal text-muted-foreground">depuis le {formatDate(guest.newsletter.since)}</span>{/if}
					{:else}
						Désabonné
					{/if}
				</dd>
			</div>
		</dl>
		<p class="mt-3 text-xs text-muted-foreground">
			L'identité d'un client est effacée un an après sa séance : l'historique ne remonte qu'à environ un an.
		</p>
	</div>

	<!-- Private note and tags (issue 050) -->
	<div class="bg-background rounded-lg border border-border-card p-4 mb-6">
		<h2 class="text-sm font-semibold text-foreground uppercase tracking-wider mb-3">Note et tags</h2>
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions (a key typed in a field takes « Enregistré » away) -->
		<form
			method="POST"
			action="?/save"
			use:enhance={fields.save.enhance}
			oninput={fields.typing}
			onkeydown={fields.typing}
			class="space-y-4"
		>
			<div>
				<label for="{uid}-note" class="block text-sm font-medium text-foreground-alt mb-1">Note privée</label>
				<textarea
					id="{uid}-note"
					name="note"
					rows="4"
					maxlength="2000"
					placeholder="Note visible des admins uniquement…"
					bind:value={fields.values.note}
					class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
				></textarea>
			</div>
			<div>
				<label for="{uid}-tags" class="block text-sm font-medium text-foreground-alt mb-1">Tags (séparés par des virgules, 5 max)</label>
				<div class="relative">
					<Tag size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<input
						id="{uid}-tags"
						type="text"
						name="tags"
						bind:value={fields.values.tags}
						placeholder="Habitué, VIP…"
						class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
					/>
				</div>
				{#if unusedSuggestions.length > 0}
					<div class="mt-2 flex flex-wrap items-center gap-1">
						<span class="text-xs text-muted-foreground mr-1">Ajouter :</span>
						{#each unusedSuggestions as tag (tag)}
							<button
								type="button"
								onclick={() => addTag(tag)}
								class="px-2 py-0.5 rounded-full border border-border-input text-xs text-foreground-alt hover:bg-muted"
							>+ {tag}</button>
						{/each}
					</div>
				{/if}
			</div>
			<div>
				<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
					<p class="min-h-8 sm:min-h-0 text-xs text-muted-foreground">
						{#if data.guest.notes}
							Modifiée le {formatDateTime(data.guest.notes.updatedAt)}
							{#if data.guest.notes.updatedByEmail}par {data.guest.notes.updatedByEmail}{/if}
						{:else}
							Aucune note enregistrée
						{/if}
					</p>
					<div class="flex items-center justify-end gap-3">
						<span role="status" class="inline-flex w-24 shrink-0 items-center justify-end gap-1 whitespace-nowrap text-sm text-green-700 dark:text-green-300">
							{#if fields.justSaved}<CheckCircle size={16} /> Enregistré{/if}
						</span>
						<SendButton busy={fields.save.busy} doing="Enregistrement…"
							class="px-4 py-2 rounded-lg bg-foreground text-background text-sm font-medium hover:opacity-90"
						>
							Enregistrer
						</SendButton>
					</div>
				</div>
				<SendProblem problem={fields.save.problem} />
			</div>
		</form>
	</div>

	<!-- Table view for desktop -->
	<div class="bg-background rounded-lg border border-border-card overflow-hidden hidden lg:block">
		<div class="overflow-x-auto">
			<table class="w-full">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Événement</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Date de séance</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Personnes</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Statut</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Personnes arrivées</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Payé</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each guest.reservations as reservation (reservation.id)}
						<tr class="hover:bg-muted/50">
							<td class="px-6 py-4">
								<a href="/admin/reservations/{reservation.id}" class="font-medium text-foreground hover:underline">{eventTitle(reservation)}</a>
							</td>
							<td class="px-6 py-4 text-foreground">{shortDate(reservation.seatingStart, reservation.timeZone)}</td>
							<td class="px-6 py-4 text-foreground">{reservation.quantity}</td>
							<td class="px-6 py-4 text-foreground">{statusLabels[reservation.status] ?? reservation.status}</td>
							<td class="px-6 py-4 text-foreground">{reservation.guestsArrived}</td>
							<td class="px-6 py-4 text-foreground">{formatCurrency(reservation.paid, reservation.currency, 'fr-FR')}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>

	<!-- Card view for mobile -->
	<div class="lg:hidden space-y-4">
		{#each guest.reservations as reservation (reservation.id)}
			<a
				href="/admin/reservations/{reservation.id}"
				class="block bg-background rounded-lg border border-border-card p-4"
			>
				<div class="flex items-center justify-between gap-2">
					<span class="font-medium text-foreground truncate">{eventTitle(reservation)}</span>
					<span class="text-xs text-muted-foreground whitespace-nowrap">{shortDate(reservation.seatingStart, reservation.timeZone)}</span>
				</div>
				<div class="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-foreground-alt">
					<span>Personnes : {reservation.quantity}</span>
					<span>{statusLabels[reservation.status] ?? reservation.status}</span>
					<span>Arrivés : {reservation.guestsArrived}</span>
					<span>Payé : {formatCurrency(reservation.paid, reservation.currency, 'fr-FR')}</span>
				</div>
			</a>
		{/each}
	</div>

	<!-- RGPD erasure (issue 055) -->
	<div class="bg-background rounded-lg border border-red-600/30 p-4 mt-6">
		<h2 class="text-sm font-semibold text-red-700 dark:text-red-300 uppercase tracking-wider mb-1">Données personnelles</h2>
		<p class="text-sm text-muted-foreground mb-4">
			En réponse à une demande d'effacement (RGPD) : anonymise toutes les réservations de ce client, efface ses exigences alimentaires, sa note et ses tags, sa newsletter, ses inscriptions en liste d'attente, ses noms sur les cartes cadeaux et les emails déjà envoyés. Les cartes cadeaux restent utilisables. Les montants, dates, statuts et identifiants Stripe sont conservés pour la comptabilité. Irréversible.
		</p>
		<button
			type="button"
			onclick={() => {
				erase.clear();
				eraseModalOpen = true;
			}}
			class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors"
		>
			<Trash2 size={16} /> Supprimer les données du client
		</button>
	</div>
</div>

<Modal
	bind:isOpen={eraseModalOpen}
	title="Supprimer les données du client"
	description="Anonymiser toutes les réservations de {guest.email} et supprimer sa note, ses tags, sa newsletter, ses listes d'attente, ses noms sur les cartes cadeaux et les emails déjà envoyés ? Cette action est irréversible."
>
	<form
		method="POST"
		action="?/erase"
		use:enhance={erase.enhance}
	>
		<div class="flex justify-end gap-3 mt-6">
			<button
				type="button"
				onclick={() => (eraseModalOpen = false)}
				class="px-6 py-2.5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium"
			>
				Annuler
			</button>
			<SendButton busy={erase.busy} doing="Suppression…"
				class="px-6 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors font-medium"
			>
				Supprimer définitivement
			</SendButton>
		</div>
		<SendProblem problem={erase.problem} />
	</form>
</Modal>

<LeaveDialog {guard} />
