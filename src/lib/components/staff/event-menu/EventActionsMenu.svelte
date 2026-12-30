<script lang="ts">
	/**
	 * Le menu ⋮ à droite du titre de la page Événement du portail Staff
	 * (issue 038) : ce que le membre du staff peut faire sur l'événement.
	 * Ce qui touche à l'app est dans le ⋮ de l'en-tête. Sans rien à offrir,
	 * le bouton ne paraît pas.
	 */
	import { DropdownMenu } from 'bits-ui';
	import { EllipsisVertical, Gift, Lock, Plus } from '@lucide/svelte';
	import { runFromMenu } from '#lib/actions/focus-back.ts';
	import { openSpotForm } from './spot-form.svelte';
	import { openCloseBookingsForm } from './close-bookings-form.svelte';

	let {
		walkIn = false,
		comp = false,
		closeBookings = false
	}: { walkIn?: boolean; comp?: boolean; closeBookings?: boolean } = $props();

	let button = $state<HTMLButtonElement | null>(null);
	/** L'action choisie, jouée une fois le menu fermé. */
	let chosen: (() => void) | null = null;

	const ITEM =
		'flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 text-sm outline-none select-none data-highlighted:bg-muted pointer-fine:min-h-9';
</script>

{#if walkIn || comp || closeBookings}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			bind:ref={button}
			aria-label="Plus d'actions"
			class="ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-md text-foreground-alt transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted data-[state=open]:text-foreground"
		>
			<EllipsisVertical class="size-5" aria-hidden="true" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Portal>
			<DropdownMenu.Content
				align="end"
				sideOffset={4}
				class="back-office focus-override z-50 min-w-56 rounded-lg border border-border-card bg-background p-1 text-foreground shadow-popover outline-none"
				onCloseAutoFocus={(event) => {
					if (!chosen) return;
					const run = chosen;
					chosen = null;
					runFromMenu(event, button, run);
				}}
			>
				{#if walkIn}
					<DropdownMenu.Item class={ITEM} onSelect={() => (chosen = () => openSpotForm('walk_in'))}>
						<Plus class="size-4" aria-hidden="true" />
						Ajouter un walk-in
					</DropdownMenu.Item>
				{/if}
				{#if comp}
					<DropdownMenu.Item class={ITEM} onSelect={() => (chosen = () => openSpotForm('comp'))}>
						<Gift class="size-4" aria-hidden="true" />
						Invité déjà sur place (offert)
					</DropdownMenu.Item>
				{/if}
				{#if closeBookings}
					{#if walkIn || comp}
						<DropdownMenu.Separator class="-mx-1 my-1 h-px bg-border" />
					{/if}
					<DropdownMenu.Item class={ITEM} onSelect={() => (chosen = openCloseBookingsForm)}>
						<Lock class="size-4" aria-hidden="true" />
						Fermer aux réservations
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
{/if}
