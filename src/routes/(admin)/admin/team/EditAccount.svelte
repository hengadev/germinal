<!-- « Modifier », on a row of Équipe > Staff or Équipe > Admin. One per page: `open(account, button)`. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { rowButton } from '#lib/actions/focus-back.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { emptyKeptText, keptText } from '#lib/utils/kept-text.svelte.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { TeamAccount, TeamList, TypedAccount } from '#lib/utils/team-account.ts';
	import AccountFields from './AccountFields.svelte';
	import { formOf, routeOf } from './team-asks.ts';

	let { list, onsaved }: { list: TeamList; onsaved: () => unknown } = $props();

	const toast = getToastContext();

	let isOpen = $state(false);
	let account = $state.raw<TeamAccount | null>(null);
	let fields = $state<AccountFields>();
	let goBack = () => {};

	const fieldsOf = ({ firstName, lastName, email, phone }: TeamAccount): TypedAccount => ({ firstName, lastName, email, phone: phone ?? '' });
	const same = (a: TypedAccount, b: TypedAccount) => (Object.keys(a) as (keyof TypedAccount)[]).every((name) => a[name] === b[name]);

	/** What was typed in a window closed by accident, with what the account held then. */
	const keyOf = ({ id }: TeamAccount) => `team-account:${id}`;
	const keptOf = (of: TeamAccount) => keptText(keyOf(of), () => ({ typed: null as TypedAccount | null, from: null as TypedAccount | null }));
	const kept = $derived(account && keptOf(account));

	const says = $derived(
		account?.invitation
			? 'Si vous changez l’adresse, l’invitation repart à la nouvelle, et l’ancien lien ne marche plus.'
			: 'Si vous changez l’adresse, un email prévient l’ancienne et la nouvelle.'
	);

	const save = sending({ says: 'text' });

	export function open(of: TeamAccount, from: EventTarget | null) {
		account = of;
		const text = keptOf(of);
		// Nothing was typed: the account as it is now, someone else may have corrected it.
		if (!text.typed || !text.from || same(text.typed, text.from)) {
			text.typed = fieldsOf(of);
			text.from = fieldsOf(of);
		}
		save.clear();
		if (from instanceof HTMLElement) {
			from.focus({ preventScroll: true });
			goBack = rowButton(from);
		}
		isOpen = true;
	}

	function cancel() {
		if (account) emptyKeptText(keyOf(account));
		isOpen = false;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (save.busy || !account || !kept?.typed || !fields?.check()) return;
		const edited = account;
		const body = formOf(list, edited.id, $state.snapshot(kept.typed));
		await save.request(routeOf(list), { method: 'PATCH', body }, async ({ success, warning }) => {
			emptyKeptText(keyOf(edited));
			isOpen = false;
			if (warning) toast.error('Le message n’est pas parti', warning);
			else toast.success('Compte modifié', success);
			await onsaved();
			await tick();
			if (!isOpen) goBack();
		});
	}
</script>

<Modal bind:isOpen title={account ? `Modifier ${account.firstName} ${account.lastName}` : undefined} description={says} held={save.busy}>
	{#if kept?.typed}
		<form onsubmit={submit} novalidate>
			<AccountFields bind:this={fields} bind:typed={kept.typed} send={save} />
			<div class="flex flex-wrap justify-end gap-3 mt-2">
				<button
					type="button"
					onclick={cancel}
					disabled={save.busy}
					class="px-6 py-2.5 min-h-11 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium disabled:cursor-not-allowed disabled:opacity-50"
				>
					Annuler
				</button>
				<SendButton busy={save.busy} doing="Enregistrement…" class="px-6 py-2.5 min-h-11 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium">
					Enregistrer
				</SendButton>
			</div>
			<SendProblem problem={save.problem} />
		</form>
	{/if}
</Modal>
