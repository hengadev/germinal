<!--
	An account of Équipe > Staff or of Équipe > Admin, on one line at every width: who, how to
	reach them, what the account waits for, then the ⋮. A computer adds the role and the day it
	was created; a phone says the role only when it is not the one of the tab.
-->
<script lang="ts">
	import { PARIS, shortDate } from '#lib/utils/french-dates.ts';
	import type { TeamAccount, TeamList } from '#lib/utils/team-account.ts';
	import AccountActions from './AccountActions.svelte';
	import AccountState from './AccountState.svelte';

	type Press = (from: HTMLButtonElement) => void;
	interface Props {
		account: TeamAccount;
		list: TeamList;
		/** One's own account: said after the name, and it cannot be deactivated. */
		isSelf?: boolean;
		/** It has just been reactivated here: its password may be forgotten. */
		isBack: boolean;
		onedit: Press;
		onlink: Press;
		ondeactivate?: Press;
	}

	let { account, list, isSelf = false, isBack, onedit, onlink, ondeactivate }: Props = $props();

	const role = $derived(account.role === 'admin' ? 'Administrateur' : 'Staff');
	const expected = $derived(account.role === list);
</script>

<li class="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-foreground/10 px-1 py-2.5 lg:grid-cols-[2.5rem_minmax(0,1fr)_16rem_auto] lg:gap-x-5 lg:px-3">
	<div class="flex size-10 items-center justify-center self-start rounded-full bg-muted text-sm font-medium text-foreground uppercase" aria-hidden="true">
		{account.firstName[0]}{account.lastName[0]}
	</div>
	<div class="min-w-0">
		<p class="truncate text-[1.0625rem] leading-snug font-medium text-foreground">
			{account.firstName} {account.lastName}
			{#if isSelf}<span class="text-[0.9rem] font-normal text-muted-foreground">(vous)</span>{/if}
		</p>
		<p class="truncate text-[0.9rem] leading-snug text-muted-foreground" title={account.email}>
			{#if !expected}<span class="lg:hidden">{role}<span class="mx-[0.45em]" aria-hidden="true">·</span></span>{/if}{account.email}
		</p>
		{#if account.phone}
			<p class="truncate text-[0.9rem] leading-snug text-muted-foreground">{account.phone}</p>
		{/if}
		<AccountState {account} {isBack} onlink={(event) => onlink(event.currentTarget)} />
	</div>
	<p class="text-[0.9375rem] leading-snug text-muted-foreground max-lg:hidden">
		<span class="block text-foreground">{role}</span>
		<span class="block text-[0.9rem] whitespace-nowrap">Créé le {shortDate(new Date(account.createdAt), PARIS)}</span>
	</p>
	<div class="-mr-2 self-start">
		<AccountActions {account} {list} {onedit} {onlink} {ondeactivate} />
	</div>
</li>
