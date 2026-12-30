<script lang="ts">
	/**
	 * Arrivées (issue 016): the Day's parties, one Service at a time
	 * (Déjeuner, Dîner), by Seating, shaped by the viewer's permissions. It
	 * opens on the Service under way. The search box and the Seating times
	 * stay on screen; one time at a time, or all of them, the one under way
	 * marked with a dot. A search looks across the whole Day: a party booked
	 * at 20 h 00 may well walk in at 20 h 45, or ask at lunch.
	 *
	 * Those with the Dietary Requirements permission get the Cuisine tab
	 * (issue 028); the badge on each PartyCard stays.
	 *
	 * Parties fully arrived fold into one line under their Seating, last in
	 * first, so the list shrinks as the Day goes (issue 017). The line says
	 * what they still owe. For whoever settles a Balance, « À régler » shows
	 * only the parties that owe something, nothing folded.
	 */
	import { untrack, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { address, eventView } from '#lib/staff/event-view.svelte.ts';
	import { flip } from 'svelte/animate';
	import { slide } from 'svelte/transition';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import { holdPlace, showCard } from './hold-place.ts';
	import { holdKeyboard } from '#lib/actions/focus-back.ts';
	import { Check, ChevronDown, ScanLine, Search } from '@lucide/svelte';
	import { openScanOverlay, scanButton } from '#lib/components/staff/scanner/scan-overlay.svelte.ts';
	import type { DayGuestList, DayGuestParty, DayGuestSeating } from '#lib/server/services/day-guest-list.ts';
	import type { StaffColleague } from '#lib/server/services/staff-portal.ts';
	import PartyCard from './PartyCard.svelte';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { plain } from '#lib/utils/french-dates.ts';
	import {
		balanceDueCents,
		capacityLabel,
		currentSeatingId,
		guests,
		hasSiteMoney,
		matches,
		moveTargetsOf,
		seatingTime,
		serviceLabel,
		servicesOf,
		type ArriveesFields,
	} from './helpers';

	let {
		list,
		fields,
		timeZone,
		canCheckIn = false,
		canCorrect = false,
		canSettle = false,
		canMove = false,
		canCancelRefund = false,
		canChangeParty = false,
		letsInByHand = null,
		upToDate,
		onshown,
		revealId = null,
		onrevealed,
	}: {
		list: DayGuestList;
		fields: ArriveesFields;
		timeZone: string;
		canCheckIn?: boolean;
		canCorrect?: boolean;
		canSettle?: boolean;
		canMove?: boolean;
		canCancelRefund?: boolean;
		canChangeParty?: boolean;
		/** Who lets in a Guest without a Ticket, for someone who cannot. */
		letsInByHand?: StaffColleague | null;
		/** « À jour à … », next to the counters. */
		upToDate?: Snippet;
		/** The meal on screen, and the hour when one is picked: the ⋮ forms open on them. */
		onshown?: (shown: { serviceId?: string; seatingId: string | null }) => void;
		/** A party just saved: its meal and hour are shown, with its card in sight. */
		revealId?: string | null;
		onrevealed?: () => void;
	} = $props();

	// The clock only moves the dot on the Seating under way, never the list: the meal is
	// chosen when the tab opens.
	let now = $state(new Date());
	$effect(() => {
		const timer = setInterval(() => (now = new Date()), 60_000);
		return () => clearInterval(timer);
	});
	const currentId = $derived(currentSeatingId(list.seatings, now));

	/** The Service shown; once chosen, kept in the address (`?service=diner`). */
	const SERVICE_PARAM = 'service';
	const serviceKey = (kind: 'lunch' | 'dinner') => (kind === 'lunch' ? 'dejeuner' : 'diner');
	const services = $derived(servicesOf(list.seatings));
	// svelte-ignore state_referenced_locally
	let serviceId = $state<string | null>(
		servicesOf(list.seatings).find((s) => serviceKey(s.kind) === address().searchParams.get(SERVICE_PARAM))?.id ??
			list.seatings.find((s) => s.id === currentSeatingId(list.seatings, new Date()))?.serviceId ??
			null
	);
	// The Service chosen may be of another Day: then the one of the moment.
	const service = $derived(
		services.find((s) => s.id === serviceId) ??
			services.find((s) => s.seatings.some((seating) => seating.id === currentId)) ??
			services[0]
	);

	function showService(id: string) {
		serviceId = id;
		filterId = null;
		writeChoice();
	}

	/** The Seating the list is filtered to, kept in the address (`?heure=20h30`). */
	const HOUR_PARAM = 'heure';
	const hourKey = (time: string) => plain(time).replace(' h ', 'h');
	// svelte-ignore state_referenced_locally
	let filterId = $state<string | null>(
		list.seatings.find((s) => hourKey(seatingTime(s, timeZone)) === address().searchParams.get(HOUR_PARAM))
			?.id ?? null
	);

	// « À régler » is offered once a party of the Day has, or had, something to pay on site:
	// on an Event paid online, with the first guest who came without a booking.
	const offersDue = $derived(canSettle && list.seatings.some((s) => s.parties.some(hasSiteMoney)));
	const dueOnly = $derived(offersDue && eventView.due);
	// A party just settled by this person stays in its place while the server offers them
	// « Annuler »: it leaves when the list is next read after that minute, which moves nothing.
	const owes = (party: DayGuestParty) => balanceDueCents(party) > 0 || (party.ownUndoLeft ?? 0) > 0;

	const serviceSeatings = $derived(service?.seatings ?? []);
	const shownId = $derived(
		eventView.query.trim() || serviceSeatings.length < 2 || !serviceSeatings.some((s) => s.id === filterId)
			? null
			: filterId
	);

	function filterTo(id: string | null) {
		filterId = id;
		writeChoice();
	}

	/** The meal and the hour chosen, said by the address: a Back or a reload brings them back. */
	function writeChoice() {
		const url = address();
		if (service) url.searchParams.set(SERVICE_PARAM, serviceKey(service.kind));
		const seating = list.seatings.find((s) => s.id === filterId);
		if (seating) url.searchParams.set(HOUR_PARAM, hourKey(seatingTime(seating, timeZone)));
		else url.searchParams.delete(HOUR_PARAM);
		goto(url, { shallow: true, replace: true, state: page.state });
	}

	$effect(() => onshown?.({ serviceId: service?.id, seatingId: shownId }));

	// On a phone, the round scan button of the bar would lie over « Entrer »: it is beside the
	// search for as long as the list is on screen.
	const scanTargets = $derived((page.data.scanTargets ?? []) as { eventId: string; title: string }[]);
	$effect(() => {
		if (scanTargets.length === 0) return;
		scanButton.inPage = true;
		return () => (scanButton.inPage = false);
	});

	let root = $state<HTMLElement | null>(null);
	let bar = $state<HTMLElement | null>(null);
	$effect.pre(() => {
		list;
		untrack(() => {
			if (root && bar) holdPlace(root, bar);
			if (root) holdKeyboard(root);
		});
	});

	$effect(() => {
		const id = revealId;
		if (!id) return;
		untrack(() => {
			onrevealed?.();
			const seating = list.seatings.find((s) => s.parties.some((p) => p.id === id));
			if (!seating) return;
			eventView.query = '';
			// Whoever is collecting goes on, unless « À régler » would hide the party.
			if (!seating.parties.some((p) => p.id === id && owes(p))) eventView.due = false;
			serviceId = seating.serviceId;
			filterId = seating.id;
			// Once the tab has written its own address, and found its place again.
			setTimeout(() => {
				// The page may have been left meanwhile: the address is that of another one.
				if (!root) return;
				writeChoice();
				showCard(root, id);
			});
		});
	});

	// A party is still expected until every one of its Guests has arrived.
	function isExpected(party: { quantity?: number; arrived?: number }): boolean {
		return party.quantity === undefined || (party.arrived ?? 0) < party.quantity;
	}

	const isInside = (party: DayGuestParty) => (party.arrived ?? 0) > 0;

	// A search covers the whole Day; otherwise the Service shown, or one of its times.
	const seatings = $derived(
		(eventView.query.trim() ? list.seatings : serviceSeatings)
			.filter((s) => shownId === null || s.id === shownId)
			.map((s) => ({ ...s, parties: s.parties.filter((p) => matches(p, eventView.query) && (!dueOnly || owes(p))) }))
			.filter((s) => (!eventView.query.trim() && !dueOnly) || s.parties.length > 0)
	);
	const found = $derived(seatings.reduce((n, s) => n + s.parties.length, 0));
	// The chips count the parties still expected: those fully in fold away.
	const expectedCount = (s: { parties: { quantity?: number; arrived?: number }[] }) =>
		s.parties.filter(isExpected).length;
	const totalParties = $derived(serviceSeatings.reduce((n, s) => n + expectedCount(s), 0));
	// With « À régler », what a tap on them would list.
	const chipCount = (s: DayGuestSeating) => (dueOnly ? s.parties.filter(owes).length : expectedCount(s));
	const serviceBooked = $derived(serviceSeatings.reduce((n, s) => n + s.booked, 0));
	// Null when one of the Seatings has no capacity: there is no total to show.
	const serviceCapacity = $derived.by<number | null>(() => {
		let sum = 0;
		for (const s of serviceSeatings) {
			if (s.totalCapacity === null) return null;
			sum += s.totalCapacity;
		}
		return sum;
	});
	/** Where nobody owes anything: the hour or the meal on screen. */
	const scope = $derived.by(() => {
		const seating = serviceSeatings.find((s) => s.id === shownId);
		if (seating) return ` à ${seatingTime(seating, timeZone)}`;
		return services.length > 1 && service ? ` au ${serviceLabel(service.kind).toLocaleLowerCase('fr-FR')}` : '';
	});

	/** What a folded line's parties still owe, or null: only who sees amounts is sent them. */
	function stillDue(parties: DayGuestParty[]): string | null {
		const cents = parties.reduce((sum, p) => sum + balanceDueCents(p), 0);
		const currency = parties.find((p) => p.currency)?.currency;
		return cents > 0 && currency ? formatCurrency(cents, currency, 'fr-FR') : null;
	}

	const CHIP =
		'inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-base tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:outline-none pointer-fine:h-10';
	const SELECTED = 'bg-foreground text-background';
	const IDLE = 'bg-muted text-foreground hover:bg-accent';
	// Two columns from left to right, like the keyboard. A line that opens leaves its neighbour as it is.
	const CARDS = 'grid grid-cols-1 items-start lg:grid-cols-2 lg:gap-x-10';
	const EMPTY = 'rounded-[1.625rem] bg-muted p-8 text-center';
</script>

{#snippet card(party: DayGuestParty, seating: DayGuestSeating, time: string)}
	<PartyCard
		{party}
		{fields}
		{timeZone}
		{canCheckIn}
		{canCorrect}
		{canSettle}
		{canMove}
		{canCancelRefund}
		{canChangeParty}
		{letsInByHand}
		{seating}
		refundPolicy={list.refundPolicy ?? null}
		seatingLabel={time}
		moveTargets={moveTargetsOf(list.seatings, party)}
	/>
{/snippet}

<div class="space-y-3 pb-6 lg:pb-0" bind:this={root} data-arrivals>
	{#if services.length > 1}
		<nav class="flex gap-1.5" aria-label="Service">
			{#each services as s (s.id)}
				<button
					type="button"
					onclick={() => showService(s.id)}
					aria-pressed={s.id === service?.id}
					class="min-h-11 flex-1 rounded-full px-5 text-base transition-colors sm:flex-none pointer-fine:min-h-10 {s.id ===
					service?.id
						? SELECTED
						: IDLE}"
				>
					{serviceLabel(s.kind)}
				</button>
			{/each}
		</nav>
	{/if}

	{#if service}
		<p class="text-sm text-muted-foreground tabular-nums">
			{#if services.length === 1}<span class="font-semibold text-foreground">{serviceLabel(service.kind)}</span> ·{/if}
			<span class="font-medium text-foreground"
				>{serviceBooked}{#if serviceCapacity !== null}&nbsp;/ {serviceCapacity}{/if}</span
			>
			{serviceBooked === 1 ? 'personne' : 'personnes'} · {totalParties}
			{totalParties === 1 ? 'réservation attendue' : 'réservations attendues'}
		</p>
	{/if}
	<!-- On a line of its own: next to the counts, it would wrap or not as they change. -->
	<div class="-mt-2">{@render upToDate?.()}</div>

	<!-- The search box and the Seating times stay on screen while the list scrolls. -->
	<div class="sticky top-0 z-20 -mx-4 space-y-1 bg-background px-4 py-2" bind:this={bar} data-bar>
		<div class="flex gap-1.5">
			<div class="relative min-w-0 flex-1" role="search">
				<label for="arrivees-search" class="sr-only">
					{fields.contact ? 'Rechercher par nom, email ou téléphone' : 'Rechercher par nom'}
				</label>
				<Search
					size={20}
					class="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground"
					aria-hidden="true"
				/>
				<input
					id="arrivees-search"
					type="search"
					bind:value={eventView.query}
					placeholder={fields.contact ? 'Nom, email ou téléphone' : 'Nom'}
					autocomplete="off"
					enterkeyhint="search"
					class="h-12 w-full rounded-full border-0 bg-muted pr-4 pl-12 text-base text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
				/>
			</div>
			{#if offersDue}
				<button
					type="button"
					onclick={() => (eventView.due = !eventView.due)}
					aria-pressed={dueOnly}
					class="h-12 shrink-0 rounded-full px-4 text-base transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:outline-none {dueOnly
						? SELECTED
						: IDLE}"
				>
					À régler
				</button>
			{/if}
			{#if scanTargets.length > 0}
				<button
					type="button"
					onclick={() => openScanOverlay(scanTargets)}
					class="flex size-12 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-transform duration-200 ease-out active:scale-95 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:outline-none lg:hidden"
					aria-label="Scanner un billet"
				>
					<ScanLine size={22} aria-hidden="true" />
				</button>
			{/if}
		</div>

		{#if !eventView.query.trim() && serviceSeatings.length > 1}
			<nav
				aria-label="Filtrer par service"
				data-no-swipe
				class="-mx-4 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				<ul class="flex w-max gap-1.5">
					<li>
						<button
							type="button"
							onclick={() => filterTo(null)}
							aria-pressed={shownId === null}
							class="{CHIP} {shownId === null ? SELECTED : IDLE}"
						>
							Tous
							<span
								class="text-sm {shownId === null ? 'opacity-75' : 'text-muted-foreground'}">{serviceSeatings.reduce((n, s) => n + chipCount(s), 0)}</span
							>
						</button>
					</li>
					{#each serviceSeatings as seating (seating.id)}
						{@const active = seating.id === shownId}
						{@const time = seatingTime(seating, timeZone)}
						{@const count = chipCount(seating)}
						<li>
							<button
								type="button"
								onclick={() => filterTo(seating.id)}
								aria-pressed={active}
								aria-current={seating.id === currentId ? 'time' : undefined}
								aria-label="{plain(time)} : {count} {count === 1
									? 'réservation'
									: 'réservations'}"
								class="{CHIP} {active ? SELECTED : IDLE} {count === 0 && !active
									? 'text-foreground-alt'
									: ''}"
							>
								{#if seating.id === currentId}
									<span class="size-1.5 rounded-full bg-current" aria-hidden="true"></span>
								{/if}
								{time}
								{#if seating.parties.length > 0}
									<span class="text-sm {active ? 'opacity-75' : 'text-muted-foreground'}">{count}</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			</nav>
		{/if}
	</div>

	{#if eventView.query.trim()}
		<p class="text-sm text-muted-foreground" aria-live="polite">
			{found === 0
				? `Aucune réservation ${dueOnly ? 'à régler ' : ''}ne correspond à « ${eventView.query.trim()} ».`
				: `${found} réservation${found === 1 ? '' : 's'}${dueOnly ? ' à régler' : ''} pour « ${eventView.query.trim()} ».`}
			<button
				type="button"
				onclick={() => (eventView.query = '')}
				class="ml-1 font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground"
			>
				Tout afficher
			</button>
		</p>
	{/if}

	{#if list.seatings.length === 0}
		<div class={EMPTY}>
			<p class="text-muted-foreground">Aucun service ce jour.</p>
		</div>
	{:else if dueOnly && found === 0 && !eventView.query.trim()}
		<div class={EMPTY}>
			<p class="text-foreground-alt" aria-live="polite">Aucune réservation à régler{scope}.</p>
		</div>
	{/if}

	{#each seatings as seating (seating.id)}
		{@const capacity = capacityLabel(seating)}
		{@const time = seatingTime(seating, timeZone)}
		<!-- « À régler » folds nothing away: those already inside come first. -->
			{@const groups = dueOnly
				? [seating.parties.filter(isInside), seating.parties.filter((p) => !isInside(p))]
				: [seating.parties.filter(isExpected)]}
			{@const folded = (dueOnly ? [] : seating.parties)
				.filter((p) => !isExpected(p))
				.slice()
				.sort(
					(a, b) =>
						(b.lastCheckInAt ? new Date(b.lastCheckInAt).getTime() : 0) -
						(a.lastCheckInAt ? new Date(a.lastCheckInAt).getTime() : 0)
				)}
		<section aria-labelledby="seating-{seating.id}">
			<!-- The time, then how many are booked: red over capacity. -->
			<div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-foreground/10 pt-2 pb-1.5">
				<h2 id="seating-{seating.id}" class="text-lg leading-tight tabular-nums text-foreground">
					{#if eventView.query.trim() && services.length > 1}<span class="font-normal text-muted-foreground"
							>{serviceLabel(seating.serviceKind)} ·</span
						>{/if}
					{time}
				</h2>
				{#if seating.bookingsClosed}
					<span class="rounded-full bg-muted px-2.5 py-0.5 text-sm text-foreground">Réservations fermées</span>
				{/if}
				{#if seating.titleFr}
					<span class="text-sm text-muted-foreground">{seating.titleFr}</span>
				{/if}
				<p class="text-sm tabular-nums {capacity.over ? 'font-medium text-red-700 dark:text-red-300' : 'text-muted-foreground'}">
					{capacity.text} personnes
				</p>
			</div>

				{#if folded.length > 0}
				{@const due = stillDue(folded)}
				{@const arrivals = folded.length === 1 ? '1 arrivée' : `${folded.length} arrivées`}
				{@const people = guests(folded.reduce((n, p) => n + (p.quantity ?? 0), 0))}
				<!-- The arrivals fold into one line under the Seating header, last in
				     first, so the list shrinks as the Day goes. -->
				<details class="group mt-2">
					<summary
						class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[1.375rem] bg-muted px-4 py-2 text-sm text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none [&::-webkit-details-marker]:hidden"
					>
						<Check class="size-4 shrink-0" aria-hidden="true" />
						{#if due}
							<!-- The money takes the place of the names, and wraps rather than being cut off. -->
							<span class="min-w-0 flex-1 tabular-nums">
								<span class="font-semibold">{arrivals}</span>
								<span class="text-muted-foreground">· {people}</span>
								<span class="font-semibold">· <span class="whitespace-nowrap">{due} à encaisser</span></span>
							</span>
						{:else}
							<span class="shrink-0 font-semibold tabular-nums">{arrivals}</span>
							<span class="shrink-0 text-muted-foreground tabular-nums">· {people}</span>
							<span class="min-w-0 flex-1 truncate text-muted-foreground">
								· {folded.map((p) => p.guestName).join(', ')}
							</span>
						{/if}
						<ChevronDown
							class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
							aria-hidden="true"
						/>
					</summary>
					<ul class={CARDS}>
						{#each folded as party, i (party.id ?? i)}
							<li animate:flip={{ duration: motion(200) }}>
								{@render card(party, seating, time)}
							</li>
						{/each}
					</ul>
				</details>
			{/if}
			{#if groups.some((group) => group.length > 0)}
				<ul class={CARDS}>
					<!-- A party that changes group is drawn anew: what holds the place under the
					     thumb does not follow it to the top. -->
					{#each groups as group, g (g)}
						{#each group as party, i (party.id ?? i)}
							<!-- A fully arrived party collapses into the folded line
							     instead of vanishing, and the list closes the gap
							     with flip (issue 033). -->
							<li
								data-party
								animate:flip={{ duration: motion(200) }}
								out:slide={{ duration: motion(200), easing: cubicOut }}
							>
								{@render card(party, seating, time)}
							</li>
						{/each}
					{/each}
				</ul>
			{/if}
			</section>
		{/each}
</div>
