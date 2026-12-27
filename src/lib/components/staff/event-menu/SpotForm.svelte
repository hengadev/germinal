<script lang="ts">
	/**
	 * Le formulaire walk-in / invitation (issues 020–021), dans une feuille
	 * en bas d'écran (issue 038) ouverte depuis le menu ⋮. La Séance se
	 * choisit parmi celles de tout le Jour, chacune avec ce qui lui reste, à
	 * partir du service et de l'heure à l'écran. Ce qui est tapé reste tant
	 * que le groupe n'est pas enregistré ; ensuite la feuille se ferme, dit
	 * ce qui a été enregistré et l'onglet Arrivées le montre.
	 */
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { fade, fly } from 'svelte/transition';
	import { untrack } from 'svelte';
	import { LoaderCircle, Minus, Plus, X } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import PhoneField from '#lib/components/ui/PhoneField.svelte';
	import type { DayGuestList } from '#lib/server/services/day-guest-list.ts';
	import {
		currentSeatingId,
		guests,
		seatingTime,
		seatsLeftLabel,
		serviceLabel,
		servicesOf
	} from '#lib/components/staff/arrivees/helpers.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { refreshPage } from '#lib/staff/offline/pages.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { emptyKeptText, keptText } from '#lib/utils/kept-text.svelte.ts';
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
		/** Appelé après un walk-in ou une invitation enregistré : montre le groupe. */
		onsaved?: (reservationId?: string) => void;
	} = $props();

	// The page renders twice (mobile and desktop): ids unique per copy.
	const uid = $props.id();
	const toast = getToastContext();
	const isCompForm = $derived(spotForm.kind === 'comp');
	let sheetEl = $state<HTMLElement | null>(null);
	let submitting = $state(false);
	/** Why nothing came back from the server, the last time it was sent. */
	let failure = $state<string | null>(null);
	/** Why the server refused it. */
	let refusal = $state<string | null>(null);

	// A walk-in and an invitation each keep their own, for each Event.
	const kind = $derived(spotForm.kind ?? 'walk_in');
	const keptKey = $derived(`spot:${page.params.id}:${kind}`);
	const typed = $derived(
		keptText(keptKey, () => ({
			firstName: '',
			lastName: '',
			quantity: 2,
			email: '',
			phone: '',
			// The number of this party: sent again because no answer came, it is recorded once.
			attempt: crypto.randomUUID(),
			/** The server has refused this number: the next time the sheet opens starts another. */
			answered: false
		}))
	);

	// The hour is this copy's own: the other copy of the page has another screen to start from.
	let hours = $state({ walk_in: '', comp: '' });
	const services = $derived(servicesOf(seatings));
	const chosen = $derived(seatings.find((s) => s.id === hours[kind]));
	// Over capacity is allowed, and said before saving, with the list as it is now.
	const over = $derived.by(() => {
		if (!chosen || chosen.totalCapacity === null) return '';
		const total = chosen.booked + typed.quantity;
		const places = chosen.totalCapacity;
		return total > places ? `${guests(total)} pour ${places} ${places === 1 ? 'place' : 'places'}` : '';
	});

	/** « 19 h 00 · 3 places libres », « 21 h 15 · complet ». */
	function hourLabel(seating: DayGuestList['seatings'][number]): string {
		const left = seatsLeftLabel(seating).toLowerCase();
		const time = seatingTime(seating, timeZone);
		return left ? `${time} · ${left}` : time;
	}

	$effect(() => {
		if (spotForm.kind) {
			untrack(() => {
				failure = null;
				refusal = null;
				// L'heure à l'écran, sinon celle du moment dans le service à l'écran. Pas
				// relue quand la liste se recharge, ni quand le formulaire a du texte : le
				// choix fait reste.
				const started = typed.firstName || typed.lastName || typed.email || typed.phone;
				if (!started || !seatings.some((s) => s.id === hours[kind])) {
					const meal = seatings.filter((s) => s.serviceId === shown?.serviceId);
					hours[kind] =
						meal.find((s) => s.id === shown?.seatingId)?.id ??
						currentSeatingId(meal.length ? meal : seatings, new Date()) ??
						'';
				}
			});
			sheetEl?.focus();
		}
	});

	function close() {
		if (typed.answered) {
			typed.attempt = crypto.randomUUID();
			typed.answered = false;
		}
		closeSpotForm();
	}

	function stepQuantity(delta: number) {
		typed.quantity = Math.max(1, typed.quantity + delta);
	}

	const BTN =
		'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
	const ROW =
		'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md border border-border-input bg-background px-3 text-sm text-foreground';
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
				refusal = null;
				// The answer may come once the sheet is closed, or opened for the other kind.
				const sent = { kind: spotForm.kind, key: keptKey, typed };
				const title = sent.kind === 'comp' ? 'Invitation enregistrée' : 'Walk-in enregistré';
				return async ({ result, update }) => {
					const lost = requestFailure(result);
					if (result.type === 'success') {
						const saved = result.data?.saved as { reservationId: string; message: string } | null | undefined;
						emptyKeptText(sent.key);
						if (spotForm.kind === sent.kind) closeSpotForm();
						submitting = false;
						if (saved) toast.success(title, saved.message, 8000);
						// So that the list has the party when it is asked to show it.
						await refreshPage(toast);
						onsaved?.(saved?.reservationId);
					} else if (result.type === 'redirect') {
						await update();
						submitting = false;
					} else {
						const why = lost ?? (result.type === 'failure' ? String(result.data?.error) : null);
						if (result.type === 'failure') sent.typed.answered = true;
						// Closed meanwhile: there is no form left to say it in.
						if (spotForm.kind !== sent.kind) {
							toast.error(sent.kind === 'comp' ? 'Invitation' : 'Walk-in', why!, 8000);
						} else {
							failure = lost;
							refusal = lost ? null : why;
						}
						submitting = false;
					}
				};
			}}
		>
			<input type="hidden" name="clientId" value={typed.attempt} />
			<fieldset class="space-y-3" disabled={submitting}>
				{#if isCompForm}
					<p class="text-sm text-muted-foreground">Offert : rien à régler, aucun billet envoyé.</p>
				{/if}
				<fieldset>
					<legend class={LABEL}>Séance</legend>
					{#each services as service (service.id)}
						{#if services.length > 1}
							<p class="mt-1 text-xs font-medium text-foreground-alt">{serviceLabel(service.kind)}</p>
						{/if}
						<div class="mt-1 space-y-1">
							{#each service.seatings as seating (seating.id)}
								<label class={ROW + (hours[kind] === seating.id ? ' border-foreground font-semibold' : '')}>
									<input
										type="radio"
										name="seatingId"
										value={seating.id}
										bind:group={hours[kind]}
										class="size-5 shrink-0 accent-foreground"
										required
									/>
									<span class="tabular-nums">{hourLabel(seating)}</span>
								</label>
							{/each}
						</div>
					{/each}
				</fieldset>
				<div class="grid grid-cols-2 gap-3">
					<div>
						<label class={LABEL} for="{uid}-first-name">Prénom</label>
						<input id="{uid}-first-name" name="firstName" type="text" bind:value={typed.firstName} maxlength="100" class={INPUT} />
					</div>
					<div>
						<label class={LABEL} for="{uid}-last-name">Nom</label>
						<input id="{uid}-last-name" name="lastName" type="text" bind:value={typed.lastName} maxlength="100" class={INPUT} />
					</div>
				</div>
				<div>
					<span class={LABEL} id="{uid}-quantity-label">Personnes</span>
					<div class="mt-1 flex items-center gap-3">
					<div
						class="inline-flex shrink-0 items-center gap-2"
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
						<span class="min-w-8 text-center text-lg font-semibold text-foreground tabular-nums">{typed.quantity}</span>
						<button
							type="button"
							onclick={() => stepQuantity(1)}
							class="{BTN} border-border-card bg-background text-foreground hover:bg-muted"
							aria-label="Ajouter une personne"
						>
							<Plus size={16} aria-hidden="true" />
						</button>
						<input type="hidden" name="quantity" value={typed.quantity} />
					</div>
						<!-- Beside the number, as tall as its buttons: it comes and goes without moving anything. -->
						<p role="status" class="min-w-0 text-sm leading-5 font-medium text-amber-700 dark:text-amber-300">{over}</p>
					</div>
				</div>
				<div class="grid gap-3 sm:grid-cols-2">
					<div>
						<label class={LABEL} for="{uid}-email">E-mail (facultatif)</label>
						<input id="{uid}-email" name="email" type="email" bind:value={typed.email} class={INPUT} />
					</div>
					<div>
						<label class={LABEL} for="{uid}-phone">Téléphone (facultatif)</label>
						<!-- The line kept under the last field: why the form was not saved comes there. -->
						<PhoneField id="{uid}-phone" name="phone" bind:value={typed.phone} class={INPUT}>
							{#if failure ?? refusal}
								<span role="alert" class="text-red-700 dark:text-red-300">{failure ?? refusal}</span>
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
