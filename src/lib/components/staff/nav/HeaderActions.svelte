<script lang="ts">
	/**
	 * Les raccourcis de l'en-tête du portail Staff, utilisables dès
	 * l'ouverture de l'app (comme l'en-tête de l'admin bancpublic) : « + »
	 * pour une Nouvelle réservation, et un menu ⋮ — ce qui touche à l'app
	 * (Actualiser, l'installer, le thème, et sur téléphone Espace Admin pour un
	 * admin et Se déconnecter),
	 * avec Fermer aux réservations et Ajouter un walk-in tant que le ⋮ de
	 * l'événement à l'écran ne les offre pas.
	 *
	 * Un raccourci agit sur l'événement ouvert s'il en fait partie ; sinon
	 * sur le seul événement possible, ou demande lequel. Il ouvre alors la
	 * page de l'événement avec la feuille du raccourci (celles du menu ⋮ de
	 * l'événement, issues 038–040).
	 */
	import { DropdownMenu } from 'bits-ui';
	import { EllipsisVertical, Download, LayoutDashboard, LoaderCircle, Lock, LogOut, Moon, Plus, RefreshCw, Sun, UserPlus } from '@lucide/svelte';
	import { page } from '$app/state';
	import { adminDarkMode } from '#lib/stores/adminDarkMode.svelte.ts';
	import { openSpotForm } from '#lib/components/staff/event-menu/spot-form.svelte.ts';
	import { canOfferInstall, openInstall } from '#lib/components/install/install-prompt.svelte.ts';
	import { openCloseBookingsForm } from '#lib/components/staff/event-menu/close-bookings-form.svelte.ts';
	import { openInviteForm } from '#lib/components/staff/event-menu/invite-form.svelte.ts';
	import { pickEvent, type PickableEvent } from './event-picker.svelte';
	import { signOut } from '#lib/staff/offline/sign-out.svelte.ts';
	import { withoutReload } from '#lib/pwa/new-version.svelte.ts';
	import { leaveApp, openPage, refreshPage } from '#lib/staff/offline/pages.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { runFromMenu, take } from '#lib/actions/focus-back.ts';
	import { eventMenuEntries, type EventPageData } from '#lib/components/staff/event-menu/event-menu-entries.ts';
	import type { HeaderActionTargets } from '#lib/server/services/staff-portal.ts';

	let {
		targets,
		/** Sur un ordinateur, « Se déconnecter » est dans le menu de gauche, toujours en vue. */
		signsOut = false,
		/** « Espace Admin », pour un admin. Sur un ordinateur, il est dans le menu de gauche. */
		adminHref = null
	}: { targets: HeaderActionTargets; signsOut?: boolean; adminHref?: string | null } = $props();

	const toast = getToastContext();
	const isDark = $derived(adminDarkMode.get());
	const canInstall = $derived(canOfferInstall());

	const onEventPage = $derived(Boolean(page.route.id?.startsWith('/(staff)/staff/events/[id]')));
	// What the ⋮ beside the title of the Event on screen already offers.
	const theirs = $derived(onEventPage ? eventMenuEntries(page.data as EventPageData) : null);
	const offersClosing = $derived(targets.closeBookings.length > 0 && !theirs?.closeBookings);
	const offersWalkIn = $derived(targets.walkIn.length > 0 && !theirs?.walkIn);

	/** Lance un raccourci sur l'événement ouvert, le seul possible, ou celui choisi. */
	function start(action: string, events: PickableEvent[], open: () => void) {
		const here = onEventPage ? page.params.id : null;
		// The « + » or the ⋮: opening another page takes the keyboard away from it.
		const from = document.activeElement;
		if (events.some((event) => event.eventId === here)) {
			open();
			return;
		}
		const go = async (event: PickableEvent) => {
			if (!(await withoutReload(() => openPage(`/staff/events/${event.eventId}`, toast)))) return;
			take(from);
			open();
		};
		if (events.length === 1) go(events[0]);
		else pickEvent(action, events, go);
	}

	const newReservation = () => start('Nouvelle invitation (offerte)', targets.invite, openInviteForm);

	let reloading = $state(false);
	async function reload() {
		reloading = true;
		try {
			await refreshPage(toast);
		} finally {
			reloading = false;
		}
	}

	let logoutForm = $state<HTMLFormElement | null>(null);

	let button = $state<HTMLButtonElement | null>(null);
	/** L'action choisie, jouée une fois le menu fermé (la feuille reçoit le focus). */
	let chosen: (() => void) | null = null;

	const ITEM =
		'flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 text-sm outline-none select-none data-highlighted:bg-muted pointer-fine:min-h-9';
</script>

<div class="flex shrink-0 items-center gap-1">
	{#if targets.invite.length > 0}
		<button
			type="button"
			onclick={newReservation}
			aria-label="Nouvelle invitation (offerte)"
			title="Nouvelle invitation (offerte)"
			class="inline-flex size-10 items-center justify-center rounded-full bg-foreground text-background transition-transform duration-150 ease-out hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 motion-reduce:transition-none"
		>
			<Plus class="size-5" aria-hidden="true" />
		</button>
	{/if}

	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			bind:ref={button}
			aria-label="Menu"
			class="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-foreground-alt transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:bg-muted data-[state=open]:text-foreground"
		>
			{#if reloading}
				<LoaderCircle class="size-5 animate-spin" aria-hidden="true" />
			{:else}
				<EllipsisVertical class="size-5" aria-hidden="true" />
			{/if}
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
				{#if offersClosing}
					<DropdownMenu.Item
						class={ITEM}
						onSelect={() =>
							(chosen = () => start('Fermer aux réservations', targets.closeBookings, openCloseBookingsForm))}
					>
						<Lock class="size-4" aria-hidden="true" />
						Fermer aux réservations
					</DropdownMenu.Item>
				{/if}
				{#if offersWalkIn}
					<DropdownMenu.Item
						class={ITEM}
						onSelect={() =>
							(chosen = () => start('Ajouter un walk-in', targets.walkIn, () => openSpotForm('walk_in')))}
					>
						<UserPlus class="size-4" aria-hidden="true" />
						Ajouter un walk-in
					</DropdownMenu.Item>
				{/if}
				{#if offersClosing || offersWalkIn}
					<DropdownMenu.Separator class="-mx-1 my-1 h-px bg-border" />
				{/if}
				<DropdownMenu.Item class={ITEM} disabled={reloading} onSelect={reload}>
					<RefreshCw class="size-4" aria-hidden="true" />
					Actualiser
				</DropdownMenu.Item>
				{#if canInstall}
					<DropdownMenu.Item class={ITEM} onSelect={() => (chosen = openInstall)}>
						<Download class="size-4" aria-hidden="true" />
						Installer l'app
					</DropdownMenu.Item>
				{/if}
				<DropdownMenu.Item class={ITEM} closeOnSelect={false} onSelect={() => adminDarkMode.toggle()}>
					{#if isDark}
						<Sun class="size-4" aria-hidden="true" />
						Mode clair
					{:else}
						<Moon class="size-4" aria-hidden="true" />
						Mode sombre
					{/if}
				</DropdownMenu.Item>
				{#if signsOut}
					<DropdownMenu.Separator class="-mx-1 my-1 h-px bg-border" />
					{#if adminHref}
						<DropdownMenu.Item class={ITEM}>
							{#snippet child({ props })}
								<a
									{...props}
									href={adminHref}
									data-sveltekit-reload
									onclick={(event) => {
										// The menu's own first: it closes.
										(props.onclick as (event: MouseEvent) => void)(event);
										leaveApp(event, toast);
									}}
								>
									<LayoutDashboard class="size-4" aria-hidden="true" />
									Espace Admin
								</a>
							{/snippet}
						</DropdownMenu.Item>
					{/if}
					<DropdownMenu.Item class={ITEM} onSelect={() => (chosen = () => signOut(toast, () => logoutForm?.requestSubmit()))}>
						<LogOut class="size-4" aria-hidden="true" />
						Se déconnecter
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
	{#if signsOut}<form method="POST" action="/logout" bind:this={logoutForm} hidden></form>{/if}
</div>
