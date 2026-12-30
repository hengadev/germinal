<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { Gift, User, Mail, Phone, Ticket } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import { textablePhone } from '#lib/utils/phone.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import PhoneField from '#lib/components/ui/PhoneField.svelte';
	import { DIETARY_REQUIREMENTS_MAX_LENGTH } from '#lib/utils/dietary-requirements.ts';

	let { data }: { data: PageData } = $props();

	const toast = getToastContext();

	const invite = sending({
		// This page holds only the form: read again, it would be empty and say nothing.
		says: { then: 'Regardez dans «\u00a0Réservations\u00a0» si l’invitation est partie avant de réessayer.' },
		done: async ({ message, warning, reservationId }) => {
			if (warning) toast.warning(warning, message, 12_000);
			else toast.success('Invitation créée', message);
			if (!reservationId) return;
			// In place of the form: a way back must not find it sent.
			await goto(`/admin/reservations/${reservationId}`, { replace: true });
			return false;
		}
	});

	let selectedSessionId = $state('');
	let quantity = $state(1);
	let firstName = $state('');
	let lastName = $state('');
	let email = $state('');
	let phone = $state('');
	let alsoByText = $state(true);

	let selectedSession = $derived(
		data.sessions.find((s: (typeof data.sessions)[number]) => s.id === selectedSessionId)
	);

	// Issue 045 : places au-delà de la capacité (0 quand la séance a de la
	// place ou n'a pas de limite) — une invitation passe quand même.
	let overflowSeats = $derived(
		selectedSession && selectedSession.availableCapacity !== null
			? Math.max(quantity - selectedSession.availableCapacity, 0)
			: 0
	);

	// The Ticket leaves for what is typed: the address, the mobile, or both.
	const byEmail = $derived(email.trim() !== '');
	const byText = $derived(data.textMessages && textablePhone(phone) !== null);

	const LABEL = 'block text-sm font-medium text-foreground-alt mb-1';
	const FIELD =
		'w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
</script>

<svelte:head>
	<title>Nouvelle invitation | Tableau de bord Admin</title>
</svelte:head>

{#snippet star()}<span class="text-red-700 dark:text-red-300">*</span>{/snippet}

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8 max-w-2xl">
	<BackLink href="/admin/reservations" />
	<div class="flex items-start gap-3 mb-8">
		<div class="flex-1 min-w-0">
			<h1 class="text-2xl font-semibold text-foreground mb-2 flex items-center gap-3">
				<Gift size={32} />
				Nouvelle invitation
			</h1>
			<p class="text-muted-foreground">
				Le client reçoit son billet, sans payer. Ses places sont retirées de la vente.
			</p>
		</div>
	</div>

	<form
		method="POST"
		action="?/create"
		use:enhance={invite.enhance}
		class="bg-background rounded-lg border border-border-card p-6 space-y-6"
	>
				<p class="text-sm text-muted-foreground"><span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span> obligatoire</p>
		<div>
			<label for="sessionId" class={LABEL}>
				Séance {@render star()}
			</label>
			<select id="sessionId" name="sessionId" required aria-describedby="sessionId-refusal" bind:value={selectedSessionId} class={FIELD}>
				<option value="" disabled selected>Choisir une séance…</option>
				{#each data.sessions as session (session.id)}
					<option value={session.id}>{session.label}</option>
				{/each}
			</select>
			<!-- It keeps its place, even empty: choosing a seating moves nothing. -->
			<p class="mt-2 min-h-10 sm:min-h-5 max-[359px]:min-h-12 text-sm max-[359px]:text-xs text-foreground-alt">
				<FieldRefusal send={invite} name="sessionId" of="sessionId" class="">
					{#if data.sessions.length === 0}
						Aucune séance publiée à venir.
					{:else if selectedSession}
						{#if overflowSeats > 0}
							<span class="font-medium text-amber-700 dark:text-amber-400" role="alert">
								{overflowSeats} place{overflowSeats > 1 ? 's' : ''} au-delà de la capacité.
							</span>
						{/if}
						{selectedSession.priceAmount === null
							? 'Offert. Ce repas n’a pas encore de prix.'
							: `Offert, au lieu de ${formatCurrency(selectedSession.priceAmount, selectedSession.currency, 'fr-FR')} par personne.`}
					{/if}
				</FieldRefusal>
			</p>
		</div>

		<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
			<!-- One of the two names is enough: the star of the other then goes. -->
			<div>
				<label for="firstName" class={LABEL}>
					<User size={14} class="inline mr-1" />
					Prénom {#if !lastName.trim()}{@render star()}{/if}
				</label>
				<input
					id="firstName"
					name="firstName"
					type="text"
					autocomplete="off"
					maxlength="100"
					required={!lastName.trim()}
					bind:value={firstName}
					class={FIELD}
				/>
				<FieldRefusal send={invite} name="firstName" of="firstName" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
			</div>
			<div>
				<label for="lastName" class={LABEL}>
					Nom {#if !firstName.trim()}{@render star()}{/if}
				</label>
				<input
					id="lastName"
					name="lastName"
					type="text"
					autocomplete="off"
					maxlength="100"
					required={!firstName.trim()}
					bind:value={lastName}
					class={FIELD}
				/>
				<FieldRefusal send={invite} name="lastName" of="lastName" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
			</div>
			<!-- Where the Ticket goes: the address, or a mobile where texts are on. -->
			<div>
				<label for="email" class={LABEL}>
					<Mail size={14} class="inline mr-1" />
					Email du client {#if !byText}{@render star()}{/if}
				</label>
				<input
					id="email"
					name="email"
					type="email"
					autocomplete="off"
					required={!byText}
					bind:value={email}
					aria-describedby="email-refusal"
					class={FIELD}
				/>
				<p class="mt-1 min-h-8 text-sm leading-4 text-foreground-alt">
					<FieldRefusal send={invite} name="email" of="email" class="">
						{#if byEmail || !data.textMessages}
							Le billet part à cette adresse.
						{:else if !byText}
							Pas d’email ? Un mobile suffit.
						{/if}
					</FieldRefusal>
				</p>
			</div>
			<div>
				<label for="phone" class={LABEL}>
					<Phone size={14} class="inline mr-1" />
					Téléphone
				</label>
				<PhoneField
					id="phone"
					name="phone"
					autocomplete="off"
					bind:value={phone}
					forTexts={data.textMessages && !byEmail && phone.trim() !== ''}
					refusal={invite.refusedAt('phone')}
					oninput={invite.clear}
					class={FIELD}
				>
					{#if byText && byEmail}
						<label class="flex items-start gap-2">
							<input type="checkbox" name="alsoByText" class="mt-px" bind:checked={alsoByText} />
							Envoyer aussi le billet par SMS
						</label>
					{:else if byText}
						<span class="text-foreground-alt">Le billet part à ce numéro, par SMS.</span>
					{/if}
				</PhoneField>
			</div>
			<div>
				<label for="quantity" class={LABEL}>
					<Ticket size={14} class="inline mr-1" />
					Personnes {@render star()}
				</label>
				<input id="quantity" name="quantity" type="number" min="1" bind:value={quantity} required class={FIELD} />
				<FieldRefusal send={invite} name="quantity" of="quantity" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
			</div>
			<div>
				<label for="locale" class={LABEL}>Langue du billet</label>
				<select id="locale" name="locale" class={FIELD}>
					<option value="fr" selected>Français</option>
					<option value="en">Anglais</option>
				</select>
			</div>
		</div>

		<div>
			<label for="dietary" class={LABEL}>Allergies ou régime</label>
			<textarea id="dietary" name="dietary" rows="3" maxlength={DIETARY_REQUIREMENTS_MAX_LENGTH} class={FIELD}></textarea>
			<FieldRefusal send={invite} name="dietary" of="dietary" class="min-h-5 pt-1 text-xs leading-4" />
			<label class="flex min-h-11 items-start gap-2 py-1 text-sm text-foreground">
				<input id="dietaryConsent" type="checkbox" name="dietaryConsent" class="mt-0.5 h-4 w-4 flex-shrink-0" />
				Le client accepte que cette information soit conservée jusqu’à 30 jours après la séance.
			</label>
			<FieldRefusal send={invite} name="dietaryConsent" of="dietaryConsent" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
		</div>

		<div class="pt-2">
			<SendButton busy={invite.busy} doing="Création…" disabled={data.sessions.length === 0}
				class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium text-sm"
			>
				<Gift size={18} />
				Créer l'invitation
			</SendButton>
		</div>
		<SendProblem problem={invite.problem} place="-mt-4 -mb-4 min-h-15 sm:min-h-10" />
	</form>
</div>
