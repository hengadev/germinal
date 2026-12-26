<script lang="ts">
	/**
	 * Le formulaire walk-in / invitation (issues 020–021), dans une feuille
	 * en bas d'écran (issue 038) ouverte depuis le menu ⋮. Mêmes champs,
	 * mêmes actions `?/walkIn` et `?/comp`, mêmes retours qu'avant. La
	 * Seating se choisit parmi celles de tout le Jour, à partir du service et de
	 * l'heure à l'écran ; après un succès la feuille se ferme et l'onglet
	 * Arrivées s'affiche.
	 */
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { fade, fly } from 'svelte/transition';
	import { untrack } from 'svelte';
	import { LoaderCircle, Minus, Plus, X } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import PhoneField from '#lib/components/ui/PhoneField.svelte';
	import type { DayGuestList } from '#lib/server/services/day-guest-list.ts';
	import { currentSeatingId, seatingTime } from '#lib/components/staff/arrivees/helpers.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { spotForm, closeSpotForm } from './spot-form.svelte';
	import { holdTab } from '#lib/actions/hold-tab.ts';

	let {
		seatings,
		timeZone,
		shown = null,
		onsaved
	}: {
		seatings: DayGuestList['seatings'];
		timeZone: string;
		/** Le service à l'écran, et l'heure quand une est choisie. */
		shown?: { serviceId?: string; seatingId: string | null } | null;
		/** Appelé après un walk-in ou une invitation enregistré : montre Arrivées. */
		onsaved?: () => void;
	} = $props();

	// The page renders twice (mobile and desktop): ids unique per copy.
	const uid = $props.id();
	const isCompForm = $derived(spotForm.kind === 'comp');
	let sheetEl = $state<HTMLElement | null>(null);
	let submitting = $state(false);
	let seatingId = $state('');
	let firstName = $state('');
	let lastName = $state('');
	let quantity = $state(2);
	let email = $state('');
	let phone = $state('');
	/** Why nothing came back from the server, the last time it was sent. */
	let failure = $state<string | null>(null);
	// The number of this attempt, until the sheet closes: sent again because no
	// answer came, the party is recorded once.
	let attempt = $state(crypto.randomUUID());

	$effect(() => {
		if (spotForm.kind) {
			// L'heure à l'écran, sinon celle du moment dans le service à l'écran. Pas
			// relue quand la liste se recharge : le choix fait reste.
			untrack(() => {
				const meal = seatings.filter((s) => s.serviceId === shown?.serviceId);
				seatingId =
					meal.find((s) => s.id === shown?.seatingId)?.id ??
					currentSeatingId(meal.length ? meal : seatings, new Date()) ??
					'';
			});
			sheetEl?.focus();
		}
	});

	const error = $derived.by(() => {
		const form = page.form as { error?: string; walkIn?: boolean; comp?: boolean } | null;
		return form && form.error && (isCompForm ? form.comp : form.walkIn) ? form.error : null;
	});

	function close() {
		closeSpotForm();
		firstName = '';
		lastName = '';
		email = '';
		phone = '';
		quantity = 2;
		failure = null;
		attempt = crypto.randomUUID();
	}

	function stepQuantity(delta: number) {
		quantity = Math.max(1, quantity + delta);
	}

	const BTN =
		'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
	const INPUT =
		'min-h-11 w-full rounded-md border border-border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
	const LABEL = 'block text-sm font-medium text-foreground';
</script>

{#if spotForm.kind}
	<div
		class="fixed inset-0 z-[59] bg-black/50"
		transition:fade={{ duration: motion(150) }}
		onclick={close}
		aria-hidden="true"
		data-no-swipe
	></div>
	<div
		bind:this={sheetEl}
		{@attach holdTab}
		role="dialog"
		aria-modal="true"
		aria-label={isCompForm ? 'Offrir une invitation' : 'Ajouter un walk-in'}
		tabindex="-1"
		class="fixed inset-x-0 bottom-0 z-[60] mx-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-border-card bg-background p-4 [@media(display-mode:standalone)]:pb-8 shadow-lg"
		transition:fly={{ y: 320, duration: motion(250), easing: cubicOut }}
		onkeydown={(event) => event.key === 'Escape' && close()}
		data-no-swipe
	>
		<header class="mb-3 flex items-center justify-between gap-3">
			<h2 class="text-lg font-semibold text-foreground">
				{isCompForm ? 'Offrir une invitation' : 'Ajouter un walk-in'}
			</h2>
			<button
				type="button"
				onclick={close}
				aria-label="Fermer"
				class="min-h-11 min-w-11 rounded-full text-foreground hover:bg-muted"
			>
				<X size={20} aria-hidden="true" />
			</button>
		</header>
		<form
			method="POST"
			action={isCompForm ? '?/comp' : '?/walkIn'}
			use:enhance={() => {
				submitting = true;
				failure = null;
				return async ({ result, update }) => {
					failure = requestFailure(result);
					if (!failure) await update();
					submitting = false;
					if (result.type === 'success') {
						close();
						onsaved?.();
					}
				};
			}}
		>
			<input type="hidden" name="clientId" value={attempt} />
			<fieldset class="space-y-3" disabled={submitting}>
				{#if isCompForm}
					<p class="text-sm text-muted-foreground">Offert : rien à régler, aucun billet envoyé.</p>
				{/if}
				<div>
					<label class={LABEL} for="{uid}-seating">Séance</label>
					<select id="{uid}-seating" name="seatingId" bind:value={seatingId} class={INPUT} required>
						{#each seatings as seating (seating.id)}
							<option value={seating.id}>{seatingTime(seating, timeZone)}</option>
						{/each}
					</select>
				</div>
				<div class="grid grid-cols-2 gap-3">
					<div>
						<label class={LABEL} for="{uid}-first-name">Prénom</label>
						<input id="{uid}-first-name" name="firstName" type="text" bind:value={firstName} maxlength="100" class={INPUT} />
					</div>
					<div>
						<label class={LABEL} for="{uid}-last-name">Nom</label>
						<input id="{uid}-last-name" name="lastName" type="text" bind:value={lastName} maxlength="100" class={INPUT} />
					</div>
				</div>
				<div>
					<span class={LABEL} id="{uid}-quantity-label">Personnes</span>
					<div
						class="mt-1 inline-flex items-center gap-2"
						role="group"
						aria-labelledby="{uid}-quantity-label"
					>
						<button
							type="button"
							onclick={() => stepQuantity(-1)}
							class="{BTN} border-border-card bg-background text-foreground hover:bg-muted"
							aria-label="Retirer une personne"
						>
							<Minus size={16} aria-hidden="true" />
						</button>
						<span class="min-w-8 text-center text-lg font-semibold text-foreground tabular-nums">{quantity}</span>
						<button
							type="button"
							onclick={() => stepQuantity(1)}
							class="{BTN} border-border-card bg-background text-foreground hover:bg-muted"
							aria-label="Ajouter une personne"
						>
							<Plus size={16} aria-hidden="true" />
						</button>
						<input type="hidden" name="quantity" value={quantity} />
					</div>
				</div>
				<div class="grid gap-3 sm:grid-cols-2">
					<div>
						<label class={LABEL} for="{uid}-email">E-mail (facultatif)</label>
						<input id="{uid}-email" name="email" type="email" bind:value={email} class={INPUT} />
					</div>
					<div>
						<label class={LABEL} for="{uid}-phone">Téléphone (facultatif)</label>
						<!-- The line kept under the last field: why the form was not saved comes there. -->
						<PhoneField id="{uid}-phone" name="phone" bind:value={phone} class={INPUT}>
							{#if failure ?? error}
								<span role="alert" class="text-red-700 dark:text-red-300">{failure ?? error}</span>
							{/if}
						</PhoneField>
					</div>
				</div>
				<button
					type="submit"
					disabled={submitting || seatings.length === 0}
					class="{BTN} w-full border-foreground bg-foreground text-background hover:bg-foreground/90 disabled:opacity-50"
				>
					{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />{/if}
					{isCompForm ? 'Offrir' : 'Enregistrer'}
				</button>
			</fieldset>
		</form>
	</div>
{/if}
