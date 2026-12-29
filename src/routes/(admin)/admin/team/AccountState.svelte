<!--
	Under a name: what the account is waiting for, in words, and the button for it. On a phone the
	other actions are out of sight, at the end of the table.
-->
<script lang="ts">
	import type { TeamAccount } from '#lib/utils/team-account.ts';

	interface Props {
		account: TeamAccount;
		/** It has just been reactivated here: its password may be forgotten. */
		isBack: boolean;
		onlink: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
	}

	let { account, isBack, onlink }: Props = $props();

	const expired = $derived(account.invitation === 'expired');
</script>

{#if account.invitation || isBack}
	<p class="mt-1 text-xs {expired ? 'text-amber-700 dark:text-amber-400' : 'text-foreground-alt'}">
		{account.invitation ? (expired ? 'Invitation expirée' : 'Invitation en attente') : 'Compte réactivé'}
	</p>
	<button
		type="button"
		data-asks="account-invitation"
		aria-label="{account.invitation ? 'Renvoyer l’invitation' : 'Renvoyer un lien'} : {account.firstName} {account.lastName}"
		onclick={onlink}
		class="min-h-11 text-xs font-medium text-foreground underline underline-offset-4 hover:no-underline pointer-fine:min-h-6"
	>
		{account.invitation ? 'Renvoyer l’invitation' : 'Renvoyer un lien'}
	</button>
{/if}
