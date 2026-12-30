<!-- « Comptes désactivés (2) », folded, under the list of Équipe > Staff and of Équipe > Admin. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { ChevronRight } from '@lucide/svelte';
	import { rowButton } from '#lib/actions/focus-back.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { dayOf } from '#lib/utils/event-time.ts';
	import { formatDay, PARIS } from '#lib/utils/french-dates.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { TeamAccount, TeamList } from '#lib/utils/team-account.ts';
	import { reactivateName, reactivation } from './team-asks.ts';

	let { accounts, list, onback }: { accounts: TeamAccount[]; list: TeamList; onback: (account: TeamAccount) => unknown } = $props();

	const toast = getToastContext();
	const send = sending({ says: 'button', toast });
	let working = $state('');

	async function reactivate(account: TeamAccount, from: HTMLElement) {
		if (send.busy) return;
		working = account.id;
		const goBack = rowButton(from);
		await send.request(...reactivation(account), async ({ success }) => {
			toast.success('Compte réactivé', success);
			await onback(account);
			await tick();
			goBack();
		});
	}

	/** « 25 décembre »: the list goes back one year at most. */
	const dayInWords = (date: Date | string) => formatDay(dayOf(date, PARIS), { day: 'numeric', month: 'long' });
</script>

{#if accounts.length > 0}
	<details class="group rounded-[1.375rem] bg-muted">
		<summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium text-foreground lg:px-5 [&::-webkit-details-marker]:hidden">
			<ChevronRight size={16} class="shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
			Comptes désactivés ({accounts.length})
		</summary>
		<ul class="divide-y divide-foreground/10 border-t border-foreground/10">
			{#each accounts as account (account.id)}
				<li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 lg:px-5">
					<div class="min-w-0">
						<p class="text-[1.0625rem] leading-snug font-medium text-foreground">{account.firstName} {account.lastName}</p>
						<p class="text-[0.9rem] leading-snug text-muted-foreground break-all">{account.email}</p>
						<p class="text-[0.9rem] leading-snug text-muted-foreground">Désactivé le {dayInWords(account.deactivatedAt!)}</p>
					</div>
					<SendButton
						type="button"
						busy={send.busy && working === account.id}
						disabled={send.busy}
						doing="Enregistrement…"
						data-asks="reactivate"
						onclick={(event) => reactivate(account, event.currentTarget)}
						aria-label="{reactivateName(account, list)} : {account.firstName} {account.lastName}"
						class="min-h-11 rounded-full bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-foreground/10"
					>
						{reactivateName(account, list)}
					</SendButton>
				</li>
			{/each}
		</ul>
	</details>
{/if}
