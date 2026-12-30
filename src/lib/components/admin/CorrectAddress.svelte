<script lang="ts" module>
	import type { FailedEmail } from '#lib/server/services/failed-emails.ts';

	/** What the window needs to know of an email. */
	export type Correctable = Pick<FailedEmail, 'id' | 'version' | 'name' | 'to' | 'about' | 'correction' | 'opensTicket'>;

	/** Which email, and what the page showed of it: the server refuses to act on anything else. */
	export const fieldsOf = (email: Pick<FailedEmail, 'id' | 'version' | 'to'>) => ({ id: email.id, version: String(email.version), shown: email.to ?? '' });
</script>

<script lang="ts">
	/**
	 * « Corriger l’adresse et renvoyer », for À traiter and « Emails envoyés »: one window per page,
	 * whose action is `correctEmail` (`failed-email-actions.ts`).
	 */
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { rowButton } from '#lib/actions/focus-back.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import FieldRefusal from './FieldRefusal.svelte';
	import SendButton from './SendButton.svelte';
	import SendProblem from './SendProblem.svelte';

	const toast = getToastContext();
	const uid = $props.id();

	let correcting = $state.raw<Correctable | null>(null);
	let isOpen = $state(false);
	/** What was typed for each email, for a window closed by accident. */
	let typed = $state<Record<string, { was: string | null; address: string; onReservation: boolean }>>({});
	let goBack = () => {};

	/** `from`: the button that asks, where the keyboard goes back. */
	export function ask(email: Correctable, from: HTMLElement) {
		// Not over an address that has changed since.
		if (typed[email.id]?.was !== email.to) typed[email.id] = { was: email.to, address: email.to ?? '', onReservation: false };
		correcting = email;
		correct.clear();
		from.focus({ preventScroll: true });
		goBack = rowButton(from);
		isOpen = true;
	}

	const correct = sending({
		says: 'once',
		done: ({ message }) => {
			isOpen = false;
			delete typed[correcting!.id];
			toast.success(message ?? 'Enregistré');
		},
		after: async () => {
			await tick();
			if (!isOpen) goBack();
		},
		failed: (problem, answer) => {
			// Refused for the address: said under it. For anything else, the row has changed.
			if (!answer || answer.field) return;
			isOpen = false;
			toast.error(answer.unknown ? 'Peut-être parti' : 'Email non envoyé', problem.text);
			// The row may no longer say what is true.
			void refreshAll();
			return true;
		}
	});

	const WINDOW_BUTTON =
		'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
</script>

<Modal
	bind:isOpen
	title="Corriger l’adresse et renvoyer"
	description={correcting ? [`« ${correcting.name} »`, correcting.about].filter(Boolean).join(' · ') : undefined}
	held={correct.busy}
>
	{#if correcting && typed[correcting.id]}
		<form method="POST" action="?/correctEmail" class="text-left" novalidate use:enhance={correct.enhance}>
			{#each Object.entries(fieldsOf(correcting)) as [name, value] (name)}
				<input type="hidden" {name} {value} />
			{/each}
			<label for="{uid}-address" class="mb-1 block text-sm font-medium text-foreground">Adresse email</label>
			<input
				id="{uid}-address"
				name="address"
				type="email"
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				bind:value={typed[correcting.id].address}
				aria-describedby="{uid}-address-refusal"
				class="min-h-11 w-full rounded-lg border border-border-input bg-background px-3 text-base text-foreground lg:text-sm"
			/>
			<FieldRefusal send={correct} name="address" of="{uid}-address">
				{#if correcting.opensTicket}Cet email ouvre le billet : seule la bonne personne doit le recevoir.{/if}
			</FieldRefusal>
			{#if correcting.correction === 'reservation'}
				<label class="mt-2 flex min-h-11 items-center gap-3 text-sm text-foreground">
					<input type="checkbox" name="onReservation" value="yes" bind:checked={typed[correcting.id].onReservation} class="size-5 shrink-0" />
					Corriger aussi la réservation
				</label>
				<p class="text-xs text-foreground-alt">Sinon, les prochains emails partiront encore à l’adresse de la réservation.</p>
			{:else if correcting.correction === 'waitlist'}
				<p class="mt-2 text-xs text-foreground-alt">L’adresse est corrigée aussi dans la liste d’attente.</p>
			{/if}
			<SendProblem problem={correct.problem?.field ? null : correct.problem} place="mt-3 min-h-10" />
			<div class="mt-3 flex flex-wrap justify-end gap-2">
				<button
					type="button"
					onclick={() => (isOpen = false)}
					disabled={correct.busy}
					class="{WINDOW_BUTTON} border border-border-input text-foreground hover:bg-muted"
				>
					Annuler
				</button>
				<SendButton busy={correct.busy} doing="Envoi…" class="{WINDOW_BUTTON} bg-foreground text-background hover:opacity-90">Renvoyer</SendButton>
			</div>
		</form>
	{/if}
</Modal>
