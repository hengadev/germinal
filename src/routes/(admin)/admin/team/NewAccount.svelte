<!-- « Ajouter un membre du staff », « Ajouter un compte admin »: whoever gets the account is invited, and chooses the password. -->
<script lang="ts">
	import { CheckCircle2, Mail, MessageSquare, XCircle } from '@lucide/svelte';
	import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { guardForm } from '#lib/utils/leave-guard.svelte.ts';
	import { LINK_LASTS } from '#lib/utils/password-links.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { SleepingAccount, TeamList } from '#lib/utils/team-account.ts';
	import AccountFields from './AccountFields.svelte';
	import { formOf, routeOf } from './team-asks.ts';

	interface Props {
		list: TeamList;
		/** Text messages can leave: without them, an invitation only goes by email. */
		textMessages?: boolean;
		oncancel: () => void;
		oncreated: () => unknown;
		/** The address belongs to a deactivated account: `question` is what the server asks. */
		onsleeping: (account: SleepingAccount, question: string, from: EventTarget | null) => void;
	}

	let { list, textMessages = false, oncancel, oncreated, onsleeping }: Props = $props();

	const uid = $props.id();
	const toast = getToastContext();

	let typed = $state({ firstName: '', lastName: '', email: '', phone: '' });
	let inviteMethod = $state<'email' | 'sms'>('email');
	let fields: AccountFields;
	let button = $state<HTMLButtonElement>();

	let created = false;
	const guard = guardForm(() => !created && Object.values(typed).some((value) => value.trim()));

	let sleeping: [account: SleepingAccount, question: string][] = [];
	const create = sending({
		// Whoever gets the account is told.
		says: 'once',
		failed: ({ text }, answer) => {
			if (!answer?.sleeping) return;
			sleeping = [[answer.sleeping, text]];
			return true;
		},
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (create.busy || !fields.check()) return;
		sleeping = [];
		const body = formOf(list, null, { ...typed, inviteMethod });
		await create.request(routeOf(list), { method: 'POST', body }, async ({ success, warning, unsent }) => {
			created = true;
			// An error stays on screen until it is closed: this account waits for its invitation.
			if (unsent) toast.error('L’invitation n’est pas partie', warning);
			else if (warning) toast.warning('Le SMS n’est pas parti', warning, 12_000);
			else toast.success('Compte créé', success);
			await oncreated();
		});
		// Asked once the form is free again: the keyboard comes back to its button.
		for (const [account, question] of sleeping) onsleeping(account, question, button ?? null);
	}
</script>

<div class="bg-background border border-border-card rounded-lg p-6">
	<h3 class="text-lg font-semibold mb-4">{list === 'staff' ? 'Créer un nouveau compte staff' : 'Créer un nouveau compte admin'}</h3>

	<form onsubmit={submit} novalidate>
		<AccountFields bind:this={fields} bind:typed send={create} askPhone={list === 'staff'} forTexts={inviteMethod === 'sms'} />

		{#if textMessages}
			<fieldset class="mb-2">
				<legend class="block text-sm font-medium text-foreground">Méthode d’envoi de l’invitation</legend>
				<div class="flex flex-wrap gap-x-4">
					<label class="flex min-h-11 items-center gap-2 cursor-pointer">
						<input type="radio" name="{uid}-method" bind:group={inviteMethod} value="email" class="w-4 h-4 text-primary border-border-input focus:ring-primary" disabled={create.busy} />
						<Mail size={16} class="text-muted-foreground" aria-hidden="true" />
						<span class="text-sm">Email</span>
					</label>
					<label class="flex min-h-11 items-center gap-2 cursor-pointer">
						<input type="radio" name="{uid}-method" bind:group={inviteMethod} value="sms" class="w-4 h-4 text-primary border-border-input focus:ring-primary" disabled={create.busy} />
						<MessageSquare size={16} class="text-muted-foreground" aria-hidden="true" />
						<span class="text-sm">SMS</span>
					</label>
				</div>
			</fieldset>
		{/if}

		<p class="mb-4 text-sm text-foreground-alt">
			{inviteMethod === 'sms' ? 'Un SMS' : 'Un email'} partira, avec un lien valable {LINK_LASTS.invitation.said} pour choisir un mot de passe.
		</p>

		<div class="flex flex-wrap items-center gap-3">
			<SendButton
				bind:element={button}
				busy={create.busy}
				doing="Création…"
				class="inline-flex min-h-11 items-center gap-2 px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
			>
				<CheckCircle2 size={16} aria-hidden="true" />
				<span>Créer le compte</span>
			</SendButton>
			<button
				type="button"
				onclick={oncancel}
				class="inline-flex min-h-11 items-center gap-2 px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50"
				disabled={create.busy}
			>
				<XCircle size={16} aria-hidden="true" />
				<span>Annuler</span>
			</button>
		</div>
		<SendProblem problem={create.problem} />
	</form>
</div>

<LeaveDialog {guard} description="Le compte n’est pas créé : ce que vous avez tapé sera perdu." />
