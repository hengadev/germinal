<script lang="ts">
	/**
	 * « Informations du client » on the page of a Reservation: who booked, one tap to write or
	 * call them, and the form that corrects it. After a new address, the page offers to send the
	 * Ticket there: nothing leaves by itself.
	 */
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { Mail, MailCheck, Pencil, Phone, Ticket, User, Utensils } from '@lucide/svelte';
	import { take, takeAt } from '#lib/actions/focus-back.ts';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import PhoneField from '#lib/components/ui/PhoneField.svelte';
	import { DIETARY_REQUIREMENTS_MAX_LENGTH } from '#lib/utils/dietary-requirements.ts';
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import { guardForm } from '#lib/utils/leave-guard.svelte.ts';
	import { phoneLink } from '#lib/utils/phone.ts';
	import { typedFields } from '#lib/utils/typed-fields.svelte.ts';

	let {
		reservation,
		ticket,
		onResend,
	}: {
		reservation: {
			id: string;
			guestName: string;
			firstName: string;
			lastName: string;
			guestEmail: string | null;
			guestPhone: string | null;
			quantity: number;
			dietaryRequirements: string | null;
			dietaryConsentAt: string | null;
			/** Nothing is left of who booked, and nothing can be written again. */
			erased: boolean;
		};
		ticket: { resendable: boolean; lastSent: { at: string } | null };
		/** Asks before sending the Ticket; `from` is the button that asks. */
		onResend: (from: EventTarget | null) => void;
	} = $props();

	const uid = $props.id();
	const toast = getToastContext();

	const saved = () => ({
		firstName: reservation.firstName,
		lastName: reservation.lastName,
		email: reservation.guestEmail ?? '',
		phone: reservation.guestPhone ?? '',
		dietary: reservation.dietaryRequirements ?? '',
		consent: reservation.dietaryRequirements ? 'on' : '',
	});
	const fields = typedFields(() => reservation.id, saved);
	/** The server writes what differs from these: what was not touched stays as others left it. */
	const shown = $derived(saved());

	/** The Reservation whose form is open: another one starts closed. */
	let editingId = $state<string | null>(null);
	const editing = $derived(editingId === reservation.id);
	const guard = guardForm(() => editing && fields.dirty);

	/** A new address has just been saved: its Ticket may be sent there, until one is. */
	let offer = $state<{ id: string; email: string; sentBefore: string | null } | null>(null);
	const offered = $derived(
		!!offer &&
			offer.id === reservation.id &&
			offer.email === reservation.guestEmail &&
			offer.sentBefore === (ticket.lastSent?.at ?? null) &&
			ticket.resendable
	);

	const save = fields.sends({
		inPage: false,
		done: ({ message }) => {
			toast.success('Succès', message);
		},
		after: async ({ emailChanged, email }) => {
			offer = emailChanged && email ? { id: reservation.id, email, sentBefore: ticket.lastSent?.at ?? null } : null;
			await close();
		},
	});

	let title = $state<HTMLElement>();
	let firstName = $state<HTMLInputElement>();
	let modify = $state<HTMLButtonElement>();

	async function open() {
		save.clear();
		fields.putBack();
		editingId = reservation.id;
		await tick();
		// On a phone a field would bring up the keyboard: the title of the form then.
		if (!take(firstName) && title) takeAt(title);
	}

	async function close() {
		editingId = null;
		await tick();
		modify?.focus({ preventScroll: true });
	}

	function cancel() {
		fields.putBack();
		save.clear();
		void close();
	}

	const LABEL = 'mb-1 block text-sm font-medium text-foreground-alt';
	const FIELD =
		'w-full rounded-lg border border-border-input bg-background px-4 py-2.5 text-sm text-foreground focus:border-transparent focus:ring-2 focus:ring-foreground focus:outline-none';
	const REFUSAL = 'min-h-9 pt-1 text-xs leading-4';
	// High enough for a finger, and as close to its label as the lines beside it.
	const CONTACT =
		'-my-2.5 inline-flex min-h-11 items-center break-all font-medium text-foreground underline underline-offset-2 lg:my-0 lg:min-h-0';
	const BUTTON =
		'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors';
	const OUTLINE = `${BUTTON} border border-border-input text-foreground-alt hover:bg-muted`;
</script>

{#snippet icon(Icon: typeof User)}
	<div class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-muted">
		<Icon size={18} class="text-muted-foreground" aria-hidden="true" />
	</div>
{/snippet}

<div class="rounded-lg border border-border-card bg-background p-6">
	{#if editing}
		<h2 bind:this={title} class="mb-4 text-lg font-semibold text-foreground">Modifier les informations du client</h2>
		<form method="POST" action="?/correct" novalidate use:enhance={save.enhance}>
			{#each ['firstName', 'lastName', 'email', 'phone', 'dietary'] as const as name (name)}
				<input type="hidden" name="shown_{name}" value={shown[name]} />
			{/each}
			<div class="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
				<div>
					<label for="{uid}-firstName" class={LABEL}>Prénom</label>
					<input
						bind:this={firstName}
						id="{uid}-firstName"
						name="firstName"
						type="text"
						autocomplete="off"
						maxlength="100"
						bind:value={fields.values.firstName}
						class={FIELD}
					/>
					<FieldRefusal send={save} name="firstName" of="{uid}-firstName" class={REFUSAL} />
				</div>
				<div>
					<label for="{uid}-lastName" class={LABEL}>Nom</label>
					<input
						id="{uid}-lastName"
						name="lastName"
						type="text"
						autocomplete="off"
						maxlength="100"
						bind:value={fields.values.lastName}
						class={FIELD}
					/>
					<FieldRefusal send={save} name="lastName" of="{uid}-lastName" class={REFUSAL} />
				</div>
				<div>
					<label for="{uid}-email" class={LABEL}>Email</label>
					<input
						id="{uid}-email"
						name="email"
						type="email"
						autocomplete="off"
						bind:value={fields.values.email}
						class={FIELD}
					/>
					<FieldRefusal send={save} name="email" of="{uid}-email" class={REFUSAL} />
				</div>
				<div>
					<label for="{uid}-phone" class={LABEL}>Téléphone</label>
					<PhoneField
						id="{uid}-phone"
						name="phone"
						autocomplete="off"
						bind:value={fields.values.phone}
						refusal={save.refusedAt('phone')}
						oninput={save.clear}
						class={FIELD}
					/>
				</div>
			</div>
			<label for="{uid}-dietary" class={LABEL}>Allergies ou régime</label>
			<textarea
				id="{uid}-dietary"
				name="dietary"
				rows="3"
				maxlength={DIETARY_REQUIREMENTS_MAX_LENGTH}
				bind:value={fields.values.dietary}
				class={FIELD}
			></textarea>
			<FieldRefusal send={save} name="dietary" of="{uid}-dietary" class="min-h-5 pt-1 text-xs leading-4" />
			<label class="flex min-h-11 items-start gap-2 py-1 text-sm text-foreground">
				<input
					id="{uid}-consent"
					type="checkbox"
					name="dietaryConsent"
					class="mt-0.5 h-4 w-4 flex-shrink-0"
					checked={fields.values.consent === 'on'}
					onchange={(event) => (fields.values.consent = event.currentTarget.checked ? 'on' : '')}
				/>
				Le client accepte que cette information soit conservée jusqu’à 30 jours après la séance.
			</label>
			<FieldRefusal send={save} name="dietaryConsent" of="{uid}-consent" class={REFUSAL} />
			<div class="flex flex-wrap gap-3">
				<SendButton busy={save.busy} doing="Enregistrement…" class="{BUTTON} bg-foreground text-background hover:opacity-90">
					Enregistrer
				</SendButton>
				<button type="button" onclick={cancel} disabled={save.busy} class="{OUTLINE} disabled:cursor-not-allowed disabled:opacity-50">
					Annuler
				</button>
			</div>
			<SendProblem problem={save.problem} />
		</form>
	{:else}
		<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
			<h2 class="text-lg font-semibold text-foreground">Informations du client</h2>
			{#if !reservation.erased}
				<button bind:this={modify} type="button" onclick={open} class={OUTLINE}>
					<Pencil size={16} aria-hidden="true" />
					Modifier
				</button>
			{/if}
		</div>
		<div class="grid gap-4">
			{#if reservation.erased}
				<p class="text-foreground-alt">Le nom, l’email et le téléphone de ce client ont été effacés.</p>
			{:else}
				<div class="flex items-center gap-3">
					{@render icon(User)}
					<div class="min-w-0">
						<div class="text-sm text-foreground-alt">Nom</div>
						<div class="font-medium break-words text-foreground">{reservation.guestName}</div>
					</div>
				</div>
			{/if}
			{#if reservation.guestEmail && !reservation.erased}
				<div class="flex items-center gap-3">
					{@render icon(Mail)}
					<div class="min-w-0">
						<div class="text-sm text-foreground-alt">Email</div>
						<a href="mailto:{reservation.guestEmail}" class={CONTACT}>{reservation.guestEmail}</a>
					</div>
				</div>
			{/if}
			{#if reservation.guestPhone}
				<div class="flex items-center gap-3">
					{@render icon(Phone)}
					<div class="min-w-0">
						<div class="text-sm text-foreground-alt">Téléphone</div>
						<a href={phoneLink(reservation.guestPhone)} class={CONTACT}>{reservation.guestPhone}</a>
					</div>
				</div>
			{/if}
			<div class="flex items-center gap-3">
				{@render icon(Ticket)}
				<div>
					<div class="text-sm text-foreground-alt">Personnes</div>
					<div class="font-medium text-foreground">{reservation.quantity} personne{reservation.quantity > 1 ? 's' : ''}</div>
				</div>
			</div>
			<!-- Health data: Admins only, erased 30 days after the Seating. -->
			{#if reservation.dietaryRequirements}
				<div class="flex items-start gap-3">
					{@render icon(Utensils)}
					<div class="min-w-0">
						<div class="text-sm text-foreground-alt">Allergies ou régime</div>
						<div class="font-medium break-words whitespace-pre-line text-foreground">{reservation.dietaryRequirements}</div>
						{#if reservation.dietaryConsentAt}
							<div class="mt-1 text-xs text-foreground-alt">
								Consentement donné le {dateTime(reservation.dietaryConsentAt, PARIS)} — effacé 30 jours après la séance.
							</div>
						{/if}
					</div>
				</div>
			{/if}
		</div>
		{#if offered}
			<button type="button" data-asks="ticket" onclick={(event) => onResend(event.currentTarget)} class="{OUTLINE} mt-4">
				<MailCheck size={16} aria-hidden="true" />
				Renvoyer le billet à cette adresse
			</button>
		{/if}
	{/if}
</div>

<LeaveDialog {guard} />
