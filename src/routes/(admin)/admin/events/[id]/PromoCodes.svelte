<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Plus, Tag, XCircle, CheckCircle2, Clock, Percent, DollarSign } from '@lucide/svelte';
	import { tick } from 'svelte';
	import AmountField from '#lib/components/AmountField.svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import RowAction from '#lib/components/admin/RowAction.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { emptyKeptText, keptText } from '#lib/utils/kept-text.svelte.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { DEFAULT_EVENT_TIME_ZONE, formatSeatingDate, formatSeatingTime } from '#lib/utils/event-time.ts';
	import { readPercent } from '#lib/utils/promo-code.ts';
	import type { PromoCodeForAdmin } from '#lib/server/services/promo-codes.ts';

	interface Props {
		data: {
			event: any;
			promoCodes: PromoCodeForAdmin[];
		};
		form?: any;
	}

	let { data }: Props = $props();

	const toast = getToastContext();

	let createDialogOpen = $state(false);

	// Kept when the window is closed by accident, for this Event only: an amount is in its currency.
	const draftKey = $derived(`promo-code:${data.event.id}`);
	const draft = $derived(
		keptText(draftKey, () => ({
			name: '',
			code: '',
			discountType: 'percent' as 'percent' | 'amount',
			/** In the Event's currency, major units: null when empty, NaN when it is no amount. */
			amount: null as number | null,
			amountTyped: null as string | null,
			percent: '',
			maxRedemptions: '' as string | number | null,
			expiresAt: ''
		}))
	);
	/** Why the reduction was refused, said under its field. */
	let valueRefusal = $state('');
	/** A percentage is judged once its field is left, not as it is typed. */
	let percentLeft = $state(false);
	const percentRead = $derived(readPercent(draft.percent));
	const percentRefusal = $derived(
		valueRefusal || (percentLeft && draft.percent.trim() !== '' && 'error' in percentRead ? percentRead.error : '')
	);

	function openCreate() {
		valueRefusal = '';
		create.clear();
		percentLeft = false;
		createDialogOpen = true;
	}

	function cancelCreate() {
		emptyKeptText(draftKey);
		createDialogOpen = false;
	}

	/** What a code may hold, as the server reads it. */
	const CODE = /^[A-Z0-9_-]+$/;
	const CODE_REFUSAL = 'Lettres sans accent, chiffres et tirets, sans espace.';

	const goToValue = () => tick().then(() => document.getElementById('promo-value')?.focus());

	// The codes are read again without `update()`: the editor has words of its own for what
	// it finds in the `form` of the page.
	const create = sending({
		says: 'once',
		before: () => {
			const codeRefused = draft.code !== '' && !CODE.test(draft.code);
			valueRefusal = draft.discountType === 'percent' && 'error' in percentRead ? percentRead.error : '';
			if (codeRefused) create.refuse('code', CODE_REFUSAL);
			else if (valueRefusal) goToValue();
			return !codeRefused && valueRefusal === '';
		},
		done: ({ success }) => {
			createDialogOpen = false;
			emptyKeptText(draftKey);
			toast.success('Succès', success ?? 'Code promo créé');
			return false;
		},
		after: () => refreshAll(),
		failed: ({ field, text }) => {
			if (field !== 'discountValue') return;
			valueRefusal = text;
			goToValue();
			return true;
		}
	});

	// Fixed-amount codes are in the Event's currency (issue 042), chosen in
	// « Menus & tarifs ».
	const eventCurrency: string = $derived(data.event?.currency ?? 'EUR');

	function formatDiscount(promoCode: PromoCodeForAdmin): string {
		const { discountType, discountValue, currency } = promoCode.coupon;
		if (discountType === 'percent') {
			return `${discountValue}% off`;
		}
		const amount = (discountValue / 100).toFixed(2);
		return `-${amount} ${(currency ?? 'EUR').toUpperCase()}`;
	}

	// The day and the hour on the Event's clock, as they were typed (ADR 0006).
	const timeZone: string = $derived(data.event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE);

	function formatExpiry(iso: string): string {
		const day = formatSeatingDate(iso, timeZone, 'fr', { day: 'numeric', month: 'short', year: 'numeric' });
		return `${day} à ${formatSeatingTime(iso, timeZone, 'fr')}`;
	}

	const VALUE_INPUT = 'w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground text-sm';

	function isExpired(iso: string | null): boolean {
		if (!iso) return false;
		return new Date(iso) < new Date();
	}
</script>

<div class="space-y-6">
	<!-- Header -->
	<div class="flex items-center justify-between">
		<div>
			<h2 class="text-xl font-semibold text-foreground">Codes promotionnels</h2>
			<p class="text-sm text-muted-foreground mt-1">
				Gérez les réductions pour cet événement
			</p>
		</div>
		<button
			onclick={openCreate}
			class="inline-flex items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors text-sm font-medium"
		>
			<Plus size={16} />
			Nouveau code
		</button>
	</div>

	<!-- Promo codes list -->
	{#if data.promoCodes.length === 0}
		<div class="bg-muted rounded-lg border border-border-card p-12 text-center">
			<Tag size={40} class="mx-auto mb-3 text-muted-foreground" />
			<p class="text-muted-foreground font-medium">Aucun code promotionnel</p>
			<p class="text-muted-foreground text-sm mt-1">Créez un code pour offrir des réductions à vos participants</p>
		</div>
	{:else}
		<div class="rounded-lg border border-border-card overflow-hidden">
			<table class="w-full text-sm">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-4 py-3 text-left font-medium text-foreground-alt">Code</th>
						<th class="px-4 py-3 text-left font-medium text-foreground-alt">Réduction</th>
						<th class="px-4 py-3 text-left font-medium text-foreground-alt">Utilisations</th>
						<th class="px-4 py-3 text-left font-medium text-foreground-alt">Expiration</th>
						<th class="px-4 py-3 text-left font-medium text-foreground-alt">Statut</th>
						<th class="px-4 py-3 text-right font-medium text-foreground-alt">Action</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.promoCodes as promoCode (promoCode.id)}
						<tr class="bg-background hover:bg-muted/50 transition-colors">
							<!-- Code + name -->
							<td class="px-4 py-3">
								<div class="font-mono font-semibold text-foreground text-sm">{promoCode.code}</div>
								<div class="text-xs text-muted-foreground mt-0.5">{promoCode.coupon.name}</div>
							</td>

							<!-- Discount -->
							<td class="px-4 py-3">
								<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">
									{#if promoCode.coupon.discountType === 'percent'}
										<Percent size={11} />
									{:else}
										<DollarSign size={11} />
									{/if}
									{formatDiscount(promoCode)}
								</span>
							</td>

							<!-- Redemptions -->
							<td class="px-4 py-3 text-foreground-alt">
								{promoCode.redemptionCount}
								{#if promoCode.maxRedemptions !== null}
									<span class="text-muted-foreground">/ {promoCode.maxRedemptions}</span>
								{:else}
									<span class="text-muted-foreground">/ ∞</span>
								{/if}
							</td>

							<!-- Expiry -->
							<td class="px-4 py-3">
								{#if promoCode.expiresAt}
									<span class="inline-flex items-center gap-1 {isExpired(promoCode.expiresAt) ? 'text-red-500' : 'text-foreground-alt'}">
										<Clock size={13} />
										{formatExpiry(promoCode.expiresAt)}
									</span>
								{:else}
									<span class="text-muted-foreground">—</span>
								{/if}
							</td>

							<!-- Status -->
							<td class="px-4 py-3">
								{#if !promoCode.active || isExpired(promoCode.expiresAt)}
									<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">
										<XCircle size={11} />
										Inactif
									</span>
								{:else}
									<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">
										<CheckCircle2 size={11} />
										Actif
									</span>
								{/if}
							</td>

							<!-- Actions -->
							<td class="px-4 py-3 text-right">
								{#if promoCode.active && !isExpired(promoCode.expiresAt)}
									<RowAction
										action="?/deactivatePromoCode"
										fields={{ promoCodeId: promoCode.id }}
										doing="Enregistrement…"
										saved="Code désactivé"
										onlyRead
										class="text-xs text-muted-foreground hover:text-red-600 transition-colors font-medium"
									>
										Désactiver
									</RowAction>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<!-- Create promo code modal -->
<Modal bind:isOpen={createDialogOpen} title="Créer un code promotionnel">
	<form
		method="POST"
		action="?/createPromoCode"
		use:enhance={create.enhance}
		class="space-y-4"
	>
		<!-- Internal name -->
		<div>
			<label for="promo-name" class="block text-sm font-medium text-foreground-alt mb-1">
				Nom interne <span class="text-red-500">*</span>
			</label>
			<input
				id="promo-name"
				name="name"
				type="text"
				bind:value={draft.name}
				required
				placeholder="Ex: Lancement ouverture"
				aria-describedby="promo-name-refusal"
				class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground text-sm"
			/>
			<FieldRefusal send={create} name="name" of="promo-name">
				<span class="text-muted-foreground">Visible uniquement dans l'administration</span>
			</FieldRefusal>
		</div>

		<!-- Code -->
		<div>
			<label for="promo-code" class="block text-sm font-medium text-foreground-alt mb-1">
				Code <span class="text-red-500">*</span>
			</label>
			<input
				id="promo-code"
				name="code"
				type="text"
				bind:value={draft.code}
				required
				placeholder="Ex: SUMMER20"
				aria-describedby="promo-code-refusal"
				class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground text-sm font-mono uppercase"
				oninput={(e) => draft.code = (e.target as HTMLInputElement).value.toUpperCase()}
			/>
			<FieldRefusal send={create} name="code" of="promo-code">
				<span class="text-muted-foreground">Lettres, chiffres, tirets et underscores uniquement</span>
			</FieldRefusal>
		</div>

		<!-- Discount type -->
		<div>
			<label class="block text-sm font-medium text-foreground-alt mb-1">
				Type de réduction <span class="text-red-500">*</span>
			</label>
			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					onclick={() => { draft.discountType = 'percent'; valueRefusal = ''; }}
					class="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-sm transition-colors {draft.discountType === 'percent' ? 'bg-foreground text-background border-foreground' : 'border-border-input text-foreground-alt hover:opacity-90'}"
				>
					<Percent size={14} />
					Pourcentage
				</button>
				<button
					type="button"
					onclick={() => { draft.discountType = 'amount'; valueRefusal = ''; }}
					class="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-sm transition-colors {draft.discountType === 'amount' ? 'bg-foreground text-background border-foreground' : 'border-border-input text-foreground-alt hover:opacity-90'}"
				>
					<DollarSign size={14} />
					Montant fixe
				</button>
			</div>
			<input type="hidden" name="discountType" value={draft.discountType} />
		</div>

		<!-- Discount value -->
		<div class="grid grid-cols-2 gap-3">
			<div>
				<label for="promo-value" class="block text-sm font-medium text-foreground-alt mb-1">
					{draft.discountType === 'percent' ? 'Pourcentage (%)' : `Montant (${eventCurrency})`} <span class="text-red-500">*</span>
				</label>
				{#if draft.discountType === 'amount'}
					<AmountField
						id="promo-value"
						name="discountValue"
						bind:value={draft.amount}
						bind:typed={draft.amountTyped}
						required
						min={0.01}
						currency={eventCurrency}
						refusal={valueRefusal}
						oninput={() => { valueRefusal = ''; }}
						placeholder="10,00"
						class={VALUE_INPUT}
					/>
				{:else}
					<input
						id="promo-value"
						name="discountValue"
						type="text"
						inputmode="numeric"
						autocomplete="off"
						bind:value={draft.percent}
						oninput={() => { valueRefusal = ''; percentLeft = false; }}
						onblur={() => (percentLeft = true)}
						aria-invalid={percentRefusal ? 'true' : undefined}
						aria-describedby={percentRefusal ? 'promo-value-refusal' : undefined}
						placeholder="20"
						class={VALUE_INPUT}
					/>
					<!-- Its place is kept from the start, as under an amount. -->
					<span id="promo-value-refusal" aria-live="polite" class="block min-h-9 pt-1 text-xs leading-4 text-red-700 dark:text-red-300">{percentRefusal}</span>
				{/if}
			</div>
			{#if draft.discountType === 'amount'}
				<p class="self-start pt-8 text-xs text-muted-foreground">
					En {eventCurrency}, la devise de l’événement (onglet « Menus &amp; tarifs »).
				</p>
			{/if}
		</div>

		<!-- Max redemptions -->
		<div>
			<label for="promo-max" class="block text-sm font-medium text-foreground-alt mb-1">
				Utilisations max <span class="text-muted-foreground font-normal">(optionnel)</span>
			</label>
			<input
				id="promo-max"
				name="maxRedemptions"
				type="number"
				bind:value={draft.maxRedemptions}
				min="1"
				placeholder="Illimité"
				class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground text-sm"
			/>
			<FieldRefusal send={create} name="maxRedemptions" of="promo-max" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
		</div>

		<!-- Expiry date -->
		<div>
			<label for="promo-expires" class="block text-sm font-medium text-foreground-alt mb-1">
				Date d'expiration <span class="text-muted-foreground font-normal">(optionnel)</span>
			</label>
			<input
				id="promo-expires"
				name="expiresAt"
				type="datetime-local"
				bind:value={draft.expiresAt}
				class="w-full px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground text-sm"
			/>
			<FieldRefusal send={create} name="expiresAt" of="promo-expires" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
		</div>

		<!-- Actions -->
		<div class="flex justify-end gap-3 pt-2">
			<button
				type="button"
				onclick={cancelCreate}
				class="px-4 py-2 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium"
			>
				Annuler
			</button>
			<SendButton busy={create.busy} doing="Création…"
				class="px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors text-sm font-medium"
			>
				Créer le code
			</SendButton>
		</div>
		<SendProblem problem={create.problem} place="-mt-2 -mb-4 min-h-15 sm:min-h-10" />
	</form>
</Modal>
