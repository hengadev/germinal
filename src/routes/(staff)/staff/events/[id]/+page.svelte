<script lang="ts">
	import type { PageData } from './$types';
	import Arrivees from '#lib/components/staff/arrivees/Arrivees.svelte';
import Aujourdhui from '#lib/components/staff/aujourdhui/Aujourdhui.svelte';
import NotesCuisine from '#lib/components/staff/arrivees/NotesCuisine.svelte';
import UpToDate from '#lib/components/staff/UpToDate.svelte';
import EventAbout from '#lib/components/staff/EventAbout.svelte';
import { formatDayKey } from '#lib/utils/event-time.ts';
import {
	address,
	eventView,
	forgetEventView,
	keepEventView,
	openEventView
} from '#lib/staff/event-view.svelte.ts';
import { noteCount as countNotes } from '#lib/components/staff/arrivees/helpers.ts';
import { scrollerOf } from '#lib/components/staff/arrivees/hold-place.ts';
import { page } from '$app/state';
import { ArrowLeft, ChevronDown, ListChecks } from '@lucide/svelte';
import EventActionsMenu from '#lib/components/staff/event-menu/EventActionsMenu.svelte';
import CloseBookings from '#lib/components/staff/event-menu/CloseBookings.svelte';
import Invite from '#lib/components/staff/event-menu/Invite.svelte';
import SpotForm from '#lib/components/staff/event-menu/SpotForm.svelte';
import CancelRefundSheet from '#lib/components/staff/arrivees/CancelRefundSheet.svelte';
import RemovePartySheet from '#lib/components/staff/arrivees/RemovePartySheet.svelte';
import PartySizeSheet from '#lib/components/staff/arrivees/PartySizeSheet.svelte';
import GiftCardSheet from '#lib/components/staff/arrivees/GiftCardSheet.svelte';
import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
import { fly } from 'svelte/transition';
import { clearSnapshots, getSnapshot, refreshSnapshot } from '#lib/staff/offline/snapshot-store.ts';
import { onlineState } from '#lib/staff/offline/online-state.svelte.ts';
import { settleSentArrivals } from '#lib/staff/offline/pending-arrivals.svelte.ts';
import { motion, cubicOut } from '#lib/components/staff/motion.ts';
import { tick, untrack } from 'svelte';
import {
	swipeDirection,
	swipeStartIgnored,
	tabAfterSwipe,
	visibleTabs,
	type StaffEventTab
} from '#lib/components/staff/swipe.ts';

	let { data }: { data: PageData } = $props();

	// At the door, Arrivées comes first; it only exists during a Day.
	// ?onglet=arrivees|cuisine|brief lets a link open a tab directly
	// (the old ?onglet=scanner falls back to the default: no Scanner tab
	// any more, issue 034 — the floating button scans).
	const fromUrl = address().searchParams.get('onglet');
	const tabFromUrl =
		fromUrl === 'arrivees' || fromUrl === 'aujourdhui' || fromUrl === 'cuisine' || fromUrl === 'brief'
			? fromUrl
			: null;
	let activeTab = $state<'arrivees' | 'aujourdhui' | 'cuisine' | 'brief'>(
		tabFromUrl ??
			(!data.access.day
				? 'brief'
				: data.access.canArrivees
					? 'arrivees'
					: data.access.canCuisine
						? 'cuisine'
						: 'brief')
	);

	// ?onglet= follows the active tab, keeping ?service= and the other params.
	// Only the tab drives this, not the address: a navigation to another
	// ?onglet= is followed by afterNavigate below.
	// Not while the page arrives: an address written then would abort the navigation, and
	// afterNavigate with it.
	let arrived = false;
	$effect(() => {
		activeTab;
		untrack(() => arrived && writeTab());
	});
	function writeTab() {
		const url = address();
		if (url.searchParams.get('onglet') !== activeTab) {
			url.searchParams.set('onglet', activeTab);
			goto(url, { shallow: true, replace: true, state: page.state });
		}
	}

	// Each tab is found again as it was left: its search, and how far down it was. What is
	// read again stays the same Event and Day, so the effects that follow them do not restart.
	const eventId = $derived(data.event.id);
	const day = $derived(data.access.day);
	$effect.pre(() => {
		const id = eventId;
		const today = day;
		untrack(() => openEventView(id, today));
	});

	// The page is drawn twice: the copy that is not displayed has no place to keep.
	const scroller = () => (tabPanel?.offsetParent ? scrollerOf(tabPanel) : null);
	function keepPlace() {
		const at = scroller();
		if (!at) return;
		eventView.places[activeTab] = at.scrollTop;
		keepEventView();
	}
	async function restorePlace() {
		await tick();
		const at = scroller();
		if (at) at.scrollTop = eventView.places[activeTab] ?? 0;
	}
	// An address written by the page itself leaves nothing. A Back says `shallow` too, when it
	// goes to such an address: it does leave the page, or open it.
	const onlyWrites = (type: string, shallow: boolean) => shallow && type !== 'popstate';
	beforeNavigate(({ type, shallow }) => {
		if (!onlyWrites(type, shallow)) keepPlace();
	});

	// Changing tab by tap or swipe: the content slides in from the side it
	// came from, and the active button scrolls into view if the bar overflows.
	let tabPanel = $state<HTMLElement | null>(null);
	let tabBar = $state<HTMLElement | null>(null);
	let tabDirection = $state(1);
	function goToTab(tab: StaffEventTab) {
		if (tab === activeTab) return;
		const order = visibleTabs({ ...data.access });
		tabDirection = order.indexOf(tab) > order.indexOf(activeTab) ? 1 : -1;
		keepPlace();
		arrived = true;
		activeTab = tab;
		restorePlace();
	}

	$effect(() => {
		activeTab;
		tabBar?.querySelector('[aria-current="page"]')?.scrollIntoView({
			block: 'nearest',
			inline: 'nearest'
		});
	});

	// Runs when the page opens, and for a link to another tab of this page, which navigates
	// without remounting it.
	afterNavigate(({ type, shallow, from }) => {
		if (onlyWrites(type, shallow)) return;
		arrived = true;
		const url = address();
		const arrives = from?.url.pathname !== url.pathname;
		// Opened anew from another page, it starts clean; Back and a reload find it as it was.
		if (arrives && type !== 'enter' && type !== 'popstate') forgetEventView();
		const tab = url.searchParams.get('onglet');
		if (tab && visibleTabs({ ...data.access }).includes(tab as StaffEventTab)) {
			goToTab(tab as StaffEventTab);
		} else writeTab();
		if (arrives) restorePlace();
	});

	// The meal on screen: the walk-in, the invitation and the closing of the ⋮ menu open on it.
	let shown = $state<{ serviceId?: string; seatingId: string | null } | null>(null);
	const onshown = (meal: { serviceId?: string; seatingId: string | null }) => (shown = meal);

	// The party just saved, for the list to show.
	let saved = $state<string | null>(null);

	// Swipe between tabs on a touch screen (issue 029). Touch events, not
	// pointer events: once the browser starts panning it cancels the pointer
	// and pointerup never comes, while touchend always does.
	let swipeStart: { x: number; y: number } | null = null;

	function onTouchStart(event: TouchEvent) {
		if (event.touches.length !== 1 || !tabPanel) {
			swipeStart = null;
			return;
		}
		const touch = event.touches[0];
		swipeStart = swipeStartIgnored(event.target as Element, tabPanel)
			? null
			: { x: touch.clientX, y: touch.clientY };
	}

	function onTouchEnd(event: TouchEvent) {
		if (!swipeStart) return;
		const touch = event.changedTouches[0];
		const dx = touch.clientX - swipeStart.x;
		const dy = touch.clientY - swipeStart.y;
		swipeStart = null;
		const direction = swipeDirection(dx, dy);
		if (!direction) return;
		const next = tabAfterSwipe(direction, activeTab, { ...data.access });
		if (next) goToTab(next);
	}

	// Issue 060 : la copie du Jour sur le téléphone — actualisée au
	// chargement, au retour du réseau, puis toutes les 3 minutes ;
	// « Hors ligne », sous le nom de l'app, en montre l'âge.
	const canSnapshot = $derived(
			Boolean(data.access.day && (data.access.canScan || data.access.canManualCheckIn))
		);
	$effect(() => {
		const id = eventId;
		const today = day;
		if (!canSnapshot || !today) return;
		getSnapshot(id).then((stored) => {
			if (stored && stored.day === today) onlineState.copyTakenAt = stored.takenAt;
			// Another Day's copy must never answer a scan.
			else if (stored) clearSnapshots();
		});
		// The layout notices when the network is back (onlineState).
		if (!onlineState.online) return;
		refreshSnapshot(id);
		const timer = setInterval(() => refreshSnapshot(id), 3 * 60_000);
		return () => clearInterval(timer);
	});

	// The arrivals recorded without a network are sent by the layout. The phone stops counting
	// those that have left once the page is read again, even much later, for lack of a network.
	$effect.pre(() => {
		data;
		untrack(settleSentArrivals);
	});

	const title = $derived(data.event.titleFr || data.event.titleEn || 'Événement sans titre');

	// The Cuisine tab's badge: the parties with Dietary Requirements.
	const notes = $derived(data.arrivees ? countNotes(data.arrivees) : 0);

	let aboutOpen = $state(false);

	// Once the last Day is over, the page says when it was.
	const endedOn = $derived(
		data.about.moment === 'after'
			? formatDayKey(data.about.days[data.about.days.length - 1].date, 'fr', { day: 'numeric', month: 'long' })
			: null
	);

	// Only those who will find a list of guests here are told that it opens.
	const listToCome = $derived(
		data.about.moment === 'before' &&
			(data.access.permissions.includes('guest_list') || data.access.permissions.includes('dietary'))
	);

	const dayLabel = $derived(
		data.access.day
			? new Intl.DateTimeFormat('fr-FR', {
				weekday: 'long',
				day: 'numeric',
				month: 'long',
				year: 'numeric',
				timeZone: 'UTC',
			}).format(new Date(`${data.access.day}T12:00:00Z`))
			: null
	);
</script>

<svelte:head>
	<title>{title} | Portail Staff</title>
</svelte:head>

<svelte:window onpagehide={keepPlace} />

{#snippet upToDate()}
	<UpToDate at={data.readAt} timeZone={data.event.timeZone} />
{/snippet}

<div class="container mx-auto px-4 py-8 lg:py-12">
	<!-- En-tête : l'événement et le jour en cours -->
	<div class="mb-6">
		<div class="flex items-center gap-2">
			<a
				href="/staff?liste"
				aria-label="Retour aux événements"
				class="-ml-3 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<ArrowLeft size={22} aria-hidden="true" />
			</a>
			<h1 class="min-w-0 break-words text-2xl lg:text-3xl font-bold text-foreground">{title}</h1>
			<EventActionsMenu
				canWalkIn={data.access.canWalkIn}
				canComp={data.access.canComp}
				canCloseBookings={data.access.canCloseBookings}
				canInvite={data.access.canInvite}
				duringDay={Boolean(data.access.day && data.arrivees)}
			/>
		</div>
		{#if !data.access.day}<EventAbout about={data.about} />{/if}
		{#if data.staffRoleName || dayLabel}
			<p class="text-sm text-foreground-alt mt-1">
				{#if data.staffRoleName}
					<span class="font-medium">Rôle :</span> {data.staffRoleName}{dayLabel ? ' —' : ''}
				{/if}
				{#if dayLabel}
					Jour en cours : <span class="font-medium capitalize">{dayLabel}</span>
				{/if}
			</p>
		{/if}
		{#if listToCome}
			<p class="text-sm text-foreground mt-2">La liste des invités s’ouvrira ici le jour même.</p>
		{:else if endedOn}
			<p class="text-sm text-foreground mt-2">Événement terminé le {endedOn}.</p>
		{/if}
		<div class="flex flex-wrap items-center gap-x-6">
			{#if data.access.day}
				<!-- The Day under way, the team is there and the guests come first. This also holds
				     the line, so that a task given or finished moves nothing below. -->
				<button
					type="button"
					aria-expanded={aboutOpen}
					onclick={() => (aboutOpen = !aboutOpen)}
					class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground"
				>
					Dates et lieu
					<ChevronDown class="size-4 transition-transform {aboutOpen ? 'rotate-180' : ''}" aria-hidden="true" />
				</button>
			{/if}
			{#if data.openTasks > 0}
				<a
					href="/staff/taches"
					class="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-foreground underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground"
				>
					<ListChecks class="size-4" aria-hidden="true" />
					{data.openTasks} tâche{data.openTasks > 1 ? 's' : ''} à faire
				</a>
			{/if}
		</div>
		{#if data.access.day && aboutOpen}<EventAbout about={data.about} />{/if}
	</div>

	<!-- Onglets : seulement ce que l'accès autorise, plus le Brief
	     (issue 032) pour tout membre du staff assigné -->
	<div class="border-b border-border-card mb-6">
			<nav
				class="flex gap-6 -mb-px overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
				aria-label="Sections de l'événement"
				bind:this={tabBar}
			>
				{#if data.access.canArrivees}
					<button
						type="button"
						onclick={() => goToTab('arrivees')}
						aria-current={activeTab === 'arrivees' ? 'page' : undefined}
						class="px-1 py-3 text-sm font-medium border-b-2 {activeTab === 'arrivees'
							? 'border-foreground text-foreground'
							: 'border-transparent text-muted-foreground hover:text-foreground'}"
					>
						Arrivées
					</button>
				{/if}
				{#if data.access.canAujourdhui}
					<button
						type="button"
						onclick={() => goToTab('aujourdhui')}
						aria-current={activeTab === 'aujourdhui' ? 'page' : undefined}
						class="px-1 py-3 text-sm font-medium border-b-2 {activeTab === 'aujourdhui'
							? 'border-foreground text-foreground'
							: 'border-transparent text-muted-foreground hover:text-foreground'}"
					>
						Aujourd'hui
					</button>
				{/if}
				{#if data.access.canCuisine}
					<button
						type="button"
						onclick={() => goToTab('cuisine')}
						aria-current={activeTab === 'cuisine' ? 'page' : undefined}
						class="inline-flex items-center gap-1.5 px-1 py-3 text-sm font-medium border-b-2 {activeTab === 'cuisine'
							? 'border-foreground text-foreground'
							: 'border-transparent text-muted-foreground hover:text-foreground'}"
					>
						Cuisine
						<span class="rounded bg-muted px-1.5 text-xs leading-5 text-foreground tabular-nums">{notes}</span>
					</button>
				{/if}
				<button
					type="button"
					onclick={() => goToTab('brief')}
					aria-current={activeTab === 'brief' ? 'page' : undefined}
					class="px-1 py-3 text-sm font-medium border-b-2 {activeTab === 'brief'
						? 'border-foreground text-foreground'
						: 'border-transparent text-muted-foreground hover:text-foreground'}"
				>
					Brief
				</button>
			</nav>
		</div>

		<!-- Contenu de l'onglet : balayable horizontalement sur mobile -->
		<div
			bind:this={tabPanel}
			ontouchstart={onTouchStart}
			ontouchend={onTouchEnd}
			ontouchcancel={() => (swipeStart = null)}
		>
			{#key activeTab}
				<div
					in:fly={{
					duration: motion(200),
					x: tabDirection * 320,
					easing: cubicOut
				}}
			>
			<!-- Onglet Arrivées -->
			{#if activeTab === 'arrivees' && data.access.canArrivees}
			<section aria-label="Arrivées">
				{#if data.arrivees}
					<Arrivees
						list={data.arrivees}
						fields={{
							guestList: data.access.permissions.includes('guest_list'),
							dietary: data.access.permissions.includes('dietary'),
							contact: data.access.permissions.includes('contact')
						}}
						timeZone={data.event.timeZone}
						canCheckIn={data.access.canManualCheckIn}
						canCorrect={data.access.canCorrect}
						canSettle={data.access.canSettle}
						canMove={data.access.canMove}
						canCancelRefund={data.access.canCancelRefund}
					canChangeParty={data.access.canChangeParty}
						letsInByHand={data.letsInByHand}
						{upToDate}
						{onshown}
						revealId={saved}
						onrevealed={() => (saved = null)}
					/>
				{:else}
					<div class="bg-background border border-border-card rounded-lg p-8 text-center">
						<p class="text-muted-foreground">Aucun jour en cours : les invités ne sont visibles que le jour J.</p>
					</div>
				{/if}
			</section>
		{/if}

		<!-- Onglet Aujourd'hui -->
		{#if activeTab === 'aujourdhui' && data.access.canAujourdhui && data.aujourdhui}
			<section aria-label="Aujourd'hui">
				<Aujourdhui attendance={data.aujourdhui} timeZone={data.event.timeZone} {upToDate} />
			</section>
		{/if}

		<!-- Onglet Cuisine -->
		{#if activeTab === 'cuisine' && data.access.canCuisine}
			<section aria-label="Cuisine">
				{#if data.arrivees}
					<NotesCuisine list={data.arrivees} timeZone={data.event.timeZone} {upToDate} {onshown} />
				{:else}
					<div class="bg-background border border-border-card rounded-lg p-8 text-center">
						<p class="text-muted-foreground">Aucun jour en cours : les invités ne sont visibles que le jour J.</p>
					</div>
				{/if}
			</section>
		{/if}

			<!-- Onglet Brief (issue 032) : le brief général puis la ou les
			     parties de rôle, en texte brut, sans Markdown -->
			{#if activeTab === 'brief'}
				<section aria-label="Brief" class="space-y-4">
					{#if !data.brief.general && !data.brief.roles.length}
						<div class="bg-background border border-border-card rounded-lg p-8 text-center">
							<p class="text-muted-foreground">Pas encore de brief pour cet événement.</p>
						</div>
					{:else}
						{#if data.brief.general}
							<div class="bg-background border border-border-card rounded-lg p-6">
								<h2 class="text-sm font-semibold text-foreground mb-2">Brief général</h2>
								<p class="text-sm text-foreground whitespace-pre-line">{data.brief.general}</p>
							</div>
						{/if}
						{#each data.brief.roles as role (role.staffRoleId)}
							<div class="bg-background border border-border-card rounded-lg p-6">
								<h2 class="text-sm font-semibold text-foreground mb-2">
									<!-- An Admin sees every role's part: no « votre ». -->
									{data.staffRoleName ? 'Pour votre rôle' : 'Rôle'} : {role.staffRoleName}
								</h2>
								<p class="text-sm text-foreground whitespace-pre-line">{role.body}</p>
							</div>
						{/each}
					{/if}
					{#if !data.access.permissions.length}
						<div class="bg-background border border-border-card rounded-lg p-8 text-center">
							<p class="text-muted-foreground">
								Vous n'avez aucune autre permission sur cet événement. Contactez l'organisateur.
							</p>
						</div>
					{/if}
				</section>
			{/if}
				</div>
			{/key}
		</div>

	<!-- Le formulaire walk-in / invitation du menu ⋮, par-dessus tout -->
	{#if data.arrivees}
		<SpotForm
			seatings={data.arrivees.seatings}
			timeZone={data.event.timeZone}
			shown={activeTab === 'arrivees' || activeTab === 'cuisine' ? shown : null}
			onsaved={(reservationId) => {
				saved = reservationId ?? null;
				goToTab('arrivees');
			}}
		/>
	{/if}

	<!-- La question avant de retirer un groupe ajouté sur place -->
	{#if data.arrivees}
		<RemovePartySheet />
	{/if}

	<!-- La feuille Annuler / Rembourser du menu ⋮ d'une carte, par-dessus tout -->
	{#if data.arrivees && data.access.canCancelRefund}
		<CancelRefundSheet />
	{/if}

	<!-- La feuille « Modifier le nombre » du menu ⋮ d'une carte, par-dessus tout -->
	{#if data.arrivees && data.access.canChangeParty}
		<PartySizeSheet />
	{/if}
	<!-- La feuille « Carte cadeau » (issue 066) : le serveur revérifie « Régler un solde » -->
	{#if data.arrivees}
		<GiftCardSheet />
	{/if}

	<!-- La feuille « Fermer aux réservations » du menu ⋮, par-dessus tout -->
	{#if data.access.canCloseBookings}
		<CloseBookings
			seatings={data.closeBookings}
			timeZone={data.event.timeZone}
			isAdmin={!data.staffRoleName}
			shown={activeTab === 'arrivees' || activeTab === 'cuisine' ? shown : null}
		/>
	{/if}

	<!-- La feuille « Nouvelle réservation » du menu ⋮, par-dessus tout -->
	{#if data.access.canInvite}
		<Invite seatings={data.invite} timeZone={data.event.timeZone} />
	{/if}
</div>
