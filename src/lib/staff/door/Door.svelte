<script lang="ts">
	/**
	 * The Staff app opened without a network, during a Day, on a phone that holds its copy: the
	 * scanner, and a search by name. No server is behind this page, and SvelteKit has not
	 * started: nothing here may ask for either (no form sent, no `goto`). What needs the server
	 * is not offered.
	 *
	 * The arrivals wait in the phone's queue. This page sends none: it opens the page asked for
	 * once the network is back, and the app sends them, or asks to sign in first.
	 */
	import { flushSync, onMount, untrack } from 'svelte';
	import { ChefHat, Gift, ScanLine, Search, UserCheck } from '@lucide/svelte';
	import AppName from '#lib/components/AppName.svelte';
	import Toaster from '#lib/components/toast/Toaster.svelte';
	import { setToastContext } from '#lib/components/toast/state.svelte.ts';
	import OfflineState from '#lib/components/staff/offline/OfflineState.svelte';
	import Scanner from '#lib/components/staff/scanner/Scanner.svelte';
	import ScanResult from '#lib/components/staff/scanner/ScanResult.svelte';
	import { arrivalSaid, sayArrival } from '#lib/components/staff/arrivees/arrival-said.svelte.ts';
	import { guests, isAllIn, serviceLabel } from '#lib/components/staff/arrivees/helpers.ts';
	import { noTicketLabel } from '#lib/components/staff/arrivees/party-actions.ts';
	import { hourOf } from '#lib/utils/french-dates.ts';
	import { searchScore, searchTerms } from '#lib/utils/fuzzy-search.ts';
	import { releaseNumberField } from '#lib/utils/number-wheel.ts';
	import { eventView, keepEventView, openEventView } from '../event-view.svelte.ts';
	import { allWritten, refreshQueueState, signedInAs } from '../offline/arrival-queue.svelte.ts';
	import { markOffline } from '../offline/online-state.svelte.ts';
	import { serverAnswers } from '../offline/pages.ts';
	import { pendingArrivalsFor } from '../offline/pending-arrivals.svelte.ts';
	import { mayStay, type SnapshotParty, type StoredSnapshot } from '../offline/snapshot-store.ts';

	let { copy }: { copy: StoredSnapshot } = $props();

	setToastContext();

	// The page did not come: whatever the browser believes, there is no network.
	markOffline();
	const { account, firstName = '', eventId, day } = untrack(() => copy);
	void signedInAs({ id: account, firstName });
	openEventView(eventId, day);

	const parties = $derived(copy.seatings.flatMap((seating) => seating.parties));
	const hasNames = $derived(parties.some((party) => party.guestName));

	let searching = $state(untrack(() => !copy.scans));
	let searchField = $state<HTMLInputElement | null>(null);

	function search() {
		// At once: later, an iPhone no longer brings its keyboard up.
		flushSync(() => (searching = true));
		searchField?.focus();
	}

	const terms = $derived(searchTerms(eventView.query));
	const found = $derived(
		copy.seatings
			.map((seating) => ({
				...seating,
				parties: seating.parties.filter((party) => terms.length === 0 || searchScore(terms, [party.guestName]) > 0)
			}))
			.filter((seating) => seating.parties.length > 0)
	);
	const count = $derived(found.reduce((sum, seating) => sum + seating.parties.length, 0));

	/** With the arrivals that wait on the phone: the copy does not have them. */
	const arrivedOf = (party: SnapshotParty) => party.arrived + (party.id ? pendingArrivalsFor(party.id) : 0);

	let chosen = $state.raw<SnapshotParty | null>(null);
	const choose = (party: SnapshotParty) => (chosen = { ...party, arrived: arrivedOf(party) });
	function admitted(count: number) {
		void sayArrival(chosen?.guestName ?? 'Réservation', count);
		chosen = null;
	}

	let scanBusy = $state(false);
	/** A Ticket is being read, or a party is on screen. */
	const busy = $derived((!searching && scanBusy) || chosen !== null);

	let typedAt = 0;
	function typed() {
		typedAt = Date.now();
		stay();
	}

	/** The page asked for is on its way, and this one still on screen. */
	let leaving = false;

	/** Somebody has started something meanwhile: the page asked for will open later. */
	function stay() {
		if (!leaving) return;
		leaving = false;
		window.stop();
	}
	$effect(() => {
		if (busy) stay();
	});

	/** The address is still the one that was asked for: this page only took its place. */
	async function openPageAsked() {
		if (leaving || !(await serverAnswers())) return;
		// What the phone could not write is written now, or would be lost with this page.
		if (!allWritten()) await refreshQueueState();
		if (leaving || busy || !allWritten() || Date.now() - typedAt < 5_000) return;
		leaving = true;
		// The search is found again in the list of arrivals.
		keepEventView();
		location.reload();
	}

	let over = $state(false);

	/** The Day is over, or the person has signed out: no guest stays on screen. */
	function closeInTime() {
		if (mayStay(copy)) return;
		over = true;
		// Read again without a copy, the page says « Pas de réseau ».
		if (allWritten()) location.reload();
	}

	onMount(() => {
		const asking = setInterval(openPageAsked, 10_000);
		const closing = setInterval(closeInTime, 60_000);
		const wake = () => {
			if (document.hidden) return;
			closeInTime();
			void openPageAsked();
		};
		// Given back by the browser as it was left, with « Retour ».
		const back = (event: PageTransitionEvent) => event.persisted && location.reload();
		addEventListener('online', openPageAsked);
		addEventListener('pageshow', back);
		document.addEventListener('visibilitychange', wake);
		return () => {
			clearInterval(asking);
			clearInterval(closing);
			removeEventListener('online', openPageAsked);
			removeEventListener('pageshow', back);
			document.removeEventListener('visibilitychange', wake);
		};
	});

	const PILL =
		'inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-background px-2.5 text-sm font-semibold tabular-nums';
	const PILL_DONE =
		'inline-flex min-h-7 items-center gap-1.5 rounded-md border border-foreground bg-foreground px-2.5 text-sm font-semibold text-background tabular-nums';
	const ROW = 'block w-full rounded-lg border border-border-card bg-background px-4 py-3 text-left';
</script>

<svelte:head>
	<title>Hors ligne | Portail Staff</title>
</svelte:head>

<svelte:window onwheel={releaseNumberField} />

{#snippet details(party: SnapshotParty)}
	{@const arrived = arrivedOf(party)}
	<span class="flex items-start justify-between gap-4">
		<span class="min-w-0 pt-0.5 text-lg leading-snug font-semibold break-words text-foreground">{party.guestName}</span>
		{#if party.quantity !== null}
			<span class="shrink-0 pt-0.5 text-lg leading-snug font-semibold text-foreground tabular-nums">{guests(party.quantity)}</span>
		{/if}
	</span>
	<span class="mt-1 flex flex-wrap gap-1.5">
		{#if party.quantity !== null}
			<span class={isAllIn({ ...party, arrived }) ? PILL_DONE : PILL}>
				<UserCheck size={14} aria-hidden="true" />
				{arrived} / {party.quantity} arrivé{arrived === 1 ? '' : 's'}
			</span>
		{/if}
		{#if party.isComp}
			<span class={PILL}><Gift size={14} aria-hidden="true" /> Offert</span>
		{:else if party.balance}
			<span class={PILL}>Reste sur place {party.balance}</span>
		{/if}
		{#if party.dietaryDeclared}
			<span class={PILL}><ChefHat size={14} class="shrink-0" aria-hidden="true" /> Régime déclaré&nbsp;: voir la cuisine.</span>
		{/if}
	</span>
{/snippet}

<div class="back-office flex h-screen h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
	<header class="shrink-0 border-b border-border-card bg-background px-4 py-1.5">
		<AppName app="staff" class="h-6 pt-0.5" />
		<div class="h-5"><OfflineState /></div>
	</header>

	<main id="contenu" class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pb-4">
		{#if !over}
			<div class="mx-auto max-w-lg">
				<h1 class="py-3 text-lg leading-snug font-semibold break-words text-foreground">{copy.title}</h1>

				{#if !searching}
					<Scanner {eventId} copyOnly onsearch={hasNames ? search : undefined} bind:busy={scanBusy} />
				{:else}
					<div class="sticky top-0 z-10 -mx-4 flex gap-1.5 bg-background px-4 py-2">
						<div class="relative min-w-0 flex-1" role="search">
							<label for="arrivees-search" class="sr-only">Rechercher par nom</label>
							<Search
								size={20}
								class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
								aria-hidden="true"
							/>
							<input
								bind:this={searchField}
								id="arrivees-search"
								type="search"
								bind:value={eventView.query}
								oninput={typed}
								placeholder="Nom"
								autocomplete="off"
								enterkeyhint="search"
								class="h-12 w-full rounded-lg border border-border-input bg-background pr-3 pl-10 text-base text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
							/>
						</div>
						{#if copy.scans}
							<button
								type="button"
								onclick={() => (searching = false)}
								class="inline-flex h-12 shrink-0 items-center gap-2 rounded-lg border border-border-card bg-background px-3 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
							>
								<ScanLine size={16} aria-hidden="true" />
								Scanner
							</button>
						{/if}
					</div>

					<!-- Always there: the list does not move when a name is typed. -->
					<p class="min-h-5 text-sm break-words text-foreground-alt" aria-live="polite">
						{#if terms.length === 0}
							{count} réservation{count === 1 ? '' : 's'}
						{:else if count === 0}
							Aucune réservation ne correspond à « {eventView.query.trim()} ».
						{:else}
							{count} réservation{count === 1 ? '' : 's'} pour « {eventView.query.trim()} ».
						{/if}
					</p>
					{#if !copy.admitsByHand}
						<p class="mt-1 text-sm text-foreground-alt">{noTicketLabel(null)}</p>
					{/if}

					{#each found as seating (seating.id)}
						{@const meal = seating.parties[0].meal}
						<section class="mt-4" aria-labelledby="seating-{seating.id}">
							<h2 id="seating-{seating.id}" class="mb-2 text-base leading-snug font-semibold text-foreground tabular-nums">
								{#if meal}{serviceLabel(meal.service)} ·{/if}
								{hourOf(seating.startTime, copy.timeZone)}
							</h2>
							<ul class="space-y-2">
								{#each seating.parties as party (party.tokenHash)}
									<li data-party-id={party.id}>
										{#if copy.admitsByHand}
											<button
												data-admit
												type="button"
												onclick={() => choose(party)}
												class="{ROW} transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
											>
												{@render details(party)}
											</button>
										{:else}
											<div class={ROW}>{@render details(party)}</div>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				{/if}
			</div>
		{/if}
	</main>

	{#if chosen && !over}
		<ScanResult
			{eventId}
			party={chosen}
			offline
			method="manual"
			onDone={admitted}
			onDismiss={() => (chosen = null)}
		/>
	{/if}

	<Toaster errorsAtTop />
</div>

<!-- The arrival just recorded, read aloud. -->
<p class="sr-only" role="status">{arrivalSaid.text}</p>
