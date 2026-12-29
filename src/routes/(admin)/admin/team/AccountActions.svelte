<!--
	The buttons of an account of Équipe > Staff and Équipe > Admin: pictures at the end of a row,
	words on a card.
-->
<script lang="ts">
	import { Key, Pencil, UserX } from '@lucide/svelte';
	import type { TeamAccount, TeamList } from '#lib/utils/team-account.ts';
	import { linkName } from './team-asks.ts';

	type Press = (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
	interface Props {
		account: TeamAccount;
		list: TeamList;
		onedit: Press;
		onlink: Press;
		/** Without it, « Désactiver » is not there: it is one's own account. */
		ondeactivate?: Press;
		/** In words. */
		written?: boolean;
	}

	let { account, list, onedit, onlink, ondeactivate, written = false }: Props = $props();

	const name = $derived(`${account.firstName} ${account.lastName}`);
	const size = $derived(
		`inline-flex items-center justify-center rounded-lg transition-colors min-h-11 ${
			written ? 'border border-border-input px-3 text-sm font-medium' : 'shrink-0 min-w-11 pointer-fine:min-h-8 pointer-fine:min-w-8'
		}`
	);
	const plain = $derived(`${size} ${written ? 'text-foreground' : 'text-foreground-alt hover:text-foreground'} hover:bg-muted`);
</script>

<div class="flex items-center justify-end gap-2 {written ? 'flex-wrap' : ''}">
	<button type="button" data-asks="edit-account" onclick={onedit} class={plain} title={written ? undefined : 'Modifier'} aria-label="Modifier {name}">
		{#if written}Modifier{:else}<Pencil size={16} aria-hidden="true" />{/if}
	</button>
	<!-- While an invitation waits, its button is beside the name, in words. -->
	{#if !account.invitation}
		<button type="button" data-asks="account-link" onclick={onlink} class={plain} title={written ? undefined : linkName(account)} aria-label="{linkName(account)} : {name}">
			{#if written}{linkName(account)}{:else}<Key size={16} aria-hidden="true" />{/if}
		</button>
	{/if}
	{#if ondeactivate}
		<button
			type="button"
			data-asks="deactivate-{list}"
			onclick={ondeactivate}
			class="{size} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
			title={written ? undefined : 'Désactiver'}
			aria-label="Désactiver {name}"
		>
			{#if written}Désactiver{:else}<UserX size={16} aria-hidden="true" />{/if}
		</button>
	{/if}
</div>
