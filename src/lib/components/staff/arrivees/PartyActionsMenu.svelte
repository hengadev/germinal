<script lang="ts">
	/**
	 * Le menu ⋮ de la carte d'une partie : ce qui sert moins souvent que
	 * « Faire entrer » et « Marquer réglé ». Le menu est portallé hors du
	 * layout : la classe `back-office` y suit les styles.
	 */
	import { DropdownMenu } from 'bits-ui';
	import { EllipsisVertical, LoaderCircle } from '@lucide/svelte';
	import { runFromMenu } from '#lib/actions/focus-back.ts';
	import type { PartyAction } from './party-actions.ts';

	let {
		guestName,
		actions,
		busy = false
	}: {
		guestName?: string;
		actions: PartyAction[];
		/** L'une d'elles attend la réponse du serveur. */
		busy?: boolean;
	} = $props();

	let button = $state<HTMLButtonElement | null>(null);
	/** L'action choisie, jouée une fois le menu fermé (issue 038). */
	let chosen: PartyAction | null = null;

	const item = (action: PartyAction) =>
		`flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 text-sm outline-none select-none pointer-fine:min-h-9 ${
			action.danger
				? 'text-red-700 data-highlighted:bg-red-600/10 dark:text-red-300'
				: 'data-highlighted:bg-muted'
		}`;
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		bind:ref={button}
		data-party-menu
		aria-label="Actions pour {guestName}"
		aria-busy={busy}
		class="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted data-[state=open]:text-foreground"
	>
		{#if busy}<LoaderCircle class="size-5 animate-spin" aria-hidden="true" />
		{:else}<EllipsisVertical class="size-5" aria-hidden="true" />{/if}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			align="end"
			sideOffset={4}
			class="back-office focus-override z-50 min-w-56 rounded-lg border border-border-card bg-background p-1 text-foreground shadow-popover outline-none"
			onCloseAutoFocus={(event) => {
				if (!chosen) return;
				const { run } = chosen;
				chosen = null;
				if (run) runFromMenu(event, button, run);
			}}
		>
			{#each actions as action (action.label)}
				{@const Icon = action.icon}
				{#if action.href}
					<DropdownMenu.Item class={item(action)}>
						{#snippet child({ props })}
							<a {...props} href={action.href}>
								<Icon class="size-4" aria-hidden="true" />
								{action.label}
							</a>
						{/snippet}
					</DropdownMenu.Item>
				{:else}
					<DropdownMenu.Item class={item(action)} onSelect={() => (chosen = action)}>
						<Icon class="size-4" aria-hidden="true" />
						{action.label}
					</DropdownMenu.Item>
				{/if}
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
