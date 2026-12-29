<!--
	The actions of one row of a list of the Admin app: one button ⋮ that opens them in words. A row
	with a single action has it written, and so does a card (`card`) with two or fewer.

	`list` is the same for every row of one list: when the row goes away, the keyboard goes on to
	the next one. The forms are here, outside the menu, which leaves the page at the click.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import { EllipsisVertical, LoaderCircle } from '@lucide/svelte';
	import { enhance } from '$app/forms';
	import { isAdrift, rowButton, runFromMenu } from '#lib/actions/focus-back.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { RowActionItem } from './row-actions.ts';
	import SendButton from './SendButton.svelte';

	let {
		name,
		list,
		actions,
		card = false
	}: {
		/** What the row shows: « Actions pour Table d’hiver ». */
		name: string;
		list: string;
		actions: RowActionItem[];
		card?: boolean;
	} = $props();

	const id = $props.id();
	const toast = getToastContext();

	const possible = $derived(actions.filter((action) => !action.refused));
	const written = $derived(actions.length === 1 || (card && possible.length <= 2));
	const kept = $derived(actions.filter((action) => !action.danger));
	const removing = $derived(actions.filter((action) => action.danger));
	const posting = $derived(actions.filter((action) => action.post));

	let menuButton = $state<HTMLButtonElement | null>(null);
	/** The action chosen in the menu, run once it has closed. */
	let chosen: RowActionItem | null = null;
	const forms = $state<Record<string, HTMLFormElement>>({});

	/** The one that was sent last. */
	let sent = $state.raw<RowActionItem['post']>();
	let goOn = () => {};

	const send = sending({
		says: 'button',
		toast,
		before: ({ submitter }) => {
			const button = submitter ?? menuButton;
			goOn = button ? rowButton(button) : () => {};
		},
		done: ({ message, success }) => {
			// Some actions answer with a sentence, others only that it is done.
			toast.success('Succès', message ?? (typeof success === 'string' ? success : (sent?.saved ?? '')));
		},
		after: async () => {
			await tick();
			if (isAdrift()) goOn();
		}
	});

	function choose(action: RowActionItem) {
		if (action.run) action.run(menuButton!);
		else if (action.post && !send.busy) {
			sent = action.post;
			forms[action.label]?.requestSubmit();
		}
	}

	const item = (action: RowActionItem) =>
		`flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 py-1.5 text-sm outline-none select-none pointer-fine:lg:min-h-9 aria-disabled:text-foreground-alt ${
			action.danger && !action.refused
				? 'text-red-700 data-highlighted:bg-red-600/10 dark:text-red-300'
				: 'data-highlighted:bg-muted'
		}`;

	const look = (action: RowActionItem) =>
		`inline-flex min-h-11 items-center justify-center rounded-lg border border-border-input px-3 text-sm font-medium transition-colors ${
			action.danger ? 'text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40' : 'text-foreground hover:bg-muted'
		}`;
	const saidOf = (action: RowActionItem) => action.said ?? `${action.label} ${name}`;
</script>

{#snippet fieldsOf(action: RowActionItem)}
	{#each Object.entries(action.post?.fields ?? {}) as [field, value] (field)}
		<input type="hidden" name={field} {value} />
	{/each}
{/snippet}

{#snippet entry(action: RowActionItem, at: string)}
	{@const Icon = action.icon}
	{#if action.href}
		<DropdownMenu.Item class={item(action)}>
			{#snippet child({ props })}
				<a {...props} href={action.href}>
					<Icon class="size-4 shrink-0" aria-hidden="true" />
					{action.label}
				</a>
			{/snippet}
		</DropdownMenu.Item>
	{:else}
		<!-- A refused action stays under the arrows, so that its reason can be read: the library's
		     own `disabled` would pass over it, and it writes `aria-disabled` itself. -->
		<DropdownMenu.Item
			class={item(action)}
			closeOnSelect={!action.refused}
			onSelect={() => (chosen = action.refused ? null : action)}
		>
			{#snippet child({ props })}
				<div
					{...props}
					aria-disabled={action.refused || (action.post && send.busy) ? true : undefined}
					aria-labelledby="{id}-{at}"
					aria-describedby={action.refused ? `${id}-${at}-reason` : undefined}
				>
					<Icon class="size-4 shrink-0" aria-hidden="true" />
					<span class="min-w-0">
						<span id="{id}-{at}" class="block">{action.label}</span>
						{#if action.refused}
							<span id="{id}-{at}-reason" class="block text-xs">{action.refused}</span>
						{/if}
					</span>
				</div>
			{/snippet}
		</DropdownMenu.Item>
	{/if}
{/snippet}

<!-- In a table, the 44 px of a button do not make the row taller than what it says. -->
<div class="flex items-center justify-end gap-2 {written ? 'flex-wrap' : ''} {card ? '' : '-my-3'}" data-row-actions={list}>
	{#if written}
		{#each possible as action (action.label)}
			{#if action.href}
				<a href={action.href} class={look(action)} aria-label={saidOf(action)}>{action.label}</a>
			{:else if action.post}
				<form method="POST" action={action.post.action} use:enhance={send.enhance}>
					{@render fieldsOf(action)}
					<SendButton
						busy={send.busy}
						doing={action.post.doing}
						class={look(action)}
						aria-label={saidOf(action)}
						onclick={() => (sent = action.post)}
					>
						{action.label}
					</SendButton>
				</form>
			{:else}
				<button
					type="button"
					class={look(action)}
					aria-label={saidOf(action)}
					aria-expanded={action.expanded}
					onclick={(event) => action.run?.(event.currentTarget)}
				>
					{action.label}
				</button>
			{/if}
		{/each}
	{:else}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				bind:ref={menuButton}
				data-row-menu
				aria-label="Actions pour {name}"
				aria-busy={send.busy}
				class="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground-alt transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted data-[state=open]:text-foreground"
			>
				{#if send.busy}<LoaderCircle class="size-5 animate-spin" aria-hidden="true" />
				{:else}<EllipsisVertical class="size-5" aria-hidden="true" />{/if}
			</DropdownMenu.Trigger>
			<DropdownMenu.Portal>
				<DropdownMenu.Content
					align="end"
					sideOffset={4}
					class="back-office focus-override z-50 max-w-72 min-w-56 rounded-lg border border-border-card bg-background p-1 text-foreground shadow-popover outline-none"
					onCloseAutoFocus={(event) => {
						const action = chosen;
						chosen = null;
						if (action) runFromMenu(event, menuButton, () => choose(action));
					}}
				>
					{#each kept as action, at (action.label)}
						{@render entry(action, `kept-${at}`)}
					{/each}
					{#if kept.length && removing.length}
						<DropdownMenu.Separator class="mx-1 my-1 h-px bg-border-card" />
					{/if}
					{#each removing as action, at (action.label)}
						{@render entry(action, `removing-${at}`)}
					{/each}
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
		{#each posting as action (action.label)}
			<form bind:this={forms[action.label]} method="POST" action={action.post!.action} use:enhance={send.enhance} hidden>
				{@render fieldsOf(action)}
			</form>
		{/each}
	{/if}
</div>
