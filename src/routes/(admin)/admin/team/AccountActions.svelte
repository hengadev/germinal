<!-- What can be done with an account of Équipe > Staff and Équipe > Admin, on its row or its card. -->
<script lang="ts">
	import { Key, Pencil, UserX } from '@lucide/svelte';
	import type { RowActionItem } from '#lib/components/admin/row-actions.ts';
	import RowActions from '#lib/components/admin/RowActions.svelte';
	import type { TeamAccount, TeamList } from '#lib/utils/team-account.ts';
	import { linkName } from './team-asks.ts';

	type Press = (from: HTMLButtonElement) => void;
	interface Props {
		account: TeamAccount;
		list: TeamList;
		onedit: Press;
		onlink: Press;
		/** Without it, « Désactiver » cannot be done: it is one's own account. */
		ondeactivate?: Press;
		card?: boolean;
	}

	let { account, list, onedit, onlink, ondeactivate, card = false }: Props = $props();

	const name = $derived(`${account.firstName} ${account.lastName}`);
	const actions = $derived<RowActionItem[]>([
		{ label: 'Modifier', icon: Pencil, run: onedit },
		// While an invitation waits, its button is beside the name, in words.
		...(account.invitation ? [] : [{ label: linkName(account), said: `${linkName(account)} : ${name}`, icon: Key, run: onlink }]),
		ondeactivate
			? { label: 'Désactiver', icon: UserX, danger: true, run: ondeactivate }
			: { label: 'Désactiver', icon: UserX, danger: true, refused: 'Vous ne pouvez pas désactiver votre propre compte', run: () => {} },
	]);
</script>

<RowActions {name} list="team-{list}" {actions} {card} />
