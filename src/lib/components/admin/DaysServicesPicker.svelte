<script module lang="ts">
	// Types shared with the pages that host the picker. The serialized form
	// of `PickedDay` is parsed server-side by `parsePickedDays`.
	export type PickerServiceKind = 'lunch' | 'dinner';
	export type PickedDay = { date: string; kinds: PickerServiceKind[] };
</script>

<script lang="ts">
	// Days & Services picker (issue 019): the admin ticks the Event's Days
	// individually on a month calendar — non-consecutive Days are allowed —
	// and picks lunch and/or dinner per Day, or once for all Days. The
	// Event's start/end dates are derived from the first and last Day.
	import { tick } from 'svelte';
	import { Popover } from 'bits-ui';
	import { CalendarDays, ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { DEFAULT_EVENT_TIME_ZONE, dayOf } from '#lib/utils/event-time.ts';
	import { capital, formatDay, longDay, plain } from '#lib/utils/french-dates.ts';

	let {
		days = $bindable(),
		idPrefix = 'days-picker',
		timeZone = DEFAULT_EVENT_TIME_ZONE,
		defaultKinds = ['dinner'],
	}: {
		/** The picked Days, kept sorted by date; two-way bound. */
		days: PickedDay[];
		/** Prefix for element ids, unique per form. */
		idPrefix?: string;
		/** The Event's Time Zone: "today" is today at the venue. */
		timeZone?: string;
		/** Meals a newly picked Day starts with (« Dupliquer » passes the
		 * source's, issue 046). */
		defaultKinds?: PickerServiceKind[];
	} = $props();

	const WEEKDAY_LABELS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
	const ORDERED_KINDS: PickerServiceKind[] = ['lunch', 'dinner'];

	function todayKey(): string {
		return dayOf(new Date(), timeZone);
	}

	function toKey(year: number, month: number, day: number): string {
		return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	}

	function sortedKinds(kinds: PickerServiceKind[]): PickerServiceKind[] {
		return ORDERED_KINDS.filter((kind) => kinds.includes(kind));
	}

	// Anchor the calendar on the first picked Day when editing, else today.
	let view = $state(monthOf(days.length > 0 ? days[0].date : todayKey()));

	function monthOf(key: string): { year: number; month: number } {
		return { year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) - 1 };
	}

	// The calendar is one Tab stop: the arrows move through it, and the day
	// it stops on is the last one the keys reached, else the picked Day of
	// the month shown, else today, else its first day.
	let calendarOpen = $state(false);
	let cursor = $state<string | null>(null);
	let gridEl: HTMLDivElement | undefined = $state();
	const CALENDAR_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

	function inView(key: string): boolean {
		return key.slice(0, 7) === toKey(view.year, view.month, 1).slice(0, 7);
	}

	function shiftKey(key: string, step: number): string {
		const next = new Date(`${key}T12:00:00Z`);
		next.setUTCDate(next.getUTCDate() + step);
		return next.toISOString().slice(0, 10);
	}

	const focusKey = $derived.by(() => {
		if (cursor && inView(cursor)) return cursor;
		const picked = sortedDays.find((day) => inView(day.date));
		if (picked) return picked.date;
		const today = todayKey();
		return inView(today) ? today : toKey(view.year, view.month, 1);
	});

	function onDayKeydown(event: KeyboardEvent, key: string) {
		const step = CALENDAR_STEPS[event.key];
		let target: string | null = null;
		if (step !== undefined) target = shiftKey(key, step);
		else if (event.key === 'Home') target = toKey(view.year, view.month, 1);
		else if (event.key === 'End') {
			const last = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
			target = toKey(view.year, view.month, last);
		}
		if (!target) return;
		// Shift keeps the Days picked: moving the focus never toggles one.
		event.preventDefault();
		cursor = target;
		if (!inView(target)) view = monthOf(target);
		void tick().then(() => gridEl?.querySelector<HTMLElement>(`[data-day="${target}"]`)?.focus());
	}

	// A click beside the open calendar closes the calendar only: the click
	// stops before the modal hosting the picker sees it as a click outside.
	$effect(() => {
		let beside = false;
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target;
			beside = calendarOpen && target instanceof Element && !target.closest('[data-days-calendar], [data-days-trigger]');
		};
		const onClick = (event: MouseEvent) => {
			if (!beside) return;
			beside = false;
			event.stopPropagation();
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		document.addEventListener('click', onClick, true);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown, true);
			document.removeEventListener('click', onClick, true);
		};
	});

	function shiftMonth(delta: number) {
		const index = view.year * 12 + view.month + delta;
		view = { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
	}

	function monthLabel(): string {
		return capital(formatDay(toKey(view.year, view.month, 15), { month: 'long', year: 'numeric' }));
	}

	interface CalendarCell {
		key: string;
		day: number;
	}

	// Monday-first grid of the viewed month, padded with empty cells.
	// Calendar arithmetic on Day keys: a Day is a date, not an instant, so
	// no Time Zone applies (Date's UTC fields are only a calendar here).
	const cells = $derived.by(() => {
		const leading = (new Date(Date.UTC(view.year, view.month, 1)).getUTCDay() + 6) % 7;
		const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
		const out: (CalendarCell | null)[] = Array.from({ length: leading }, () => null);
		for (let day = 1; day <= daysInMonth; day++) {
			out.push({ key: toKey(view.year, view.month, day), day });
		}
		return out;
	});

	function dayByKey(key: string): PickedDay | undefined {
		return days.find((day) => day.date === key);
	}

	function toggleDay(key: string) {
		if (dayByKey(key)) {
			days = days.filter((day) => day.date !== key);
		} else {
			// A newly picked Day defaults to dinner (or the given defaultKinds) — most Germinal meals are
			// dinners; adjust per Day or with the "tous les jours" controls.
			days = sortDays([...days, { date: key, kinds: sortedKinds(newDayKinds) }]);
		}
	}

	const newDayKinds = $derived<PickerServiceKind[]>(defaultKinds.length > 0 ? defaultKinds : ['dinner']);
	const KIND_LABELS: Record<PickerServiceKind, string> = { lunch: 'déjeuner', dinner: 'dîner' };
	const newDayKindsLabel = $derived(sortedKinds(newDayKinds).map((kind) => KIND_LABELS[kind]).join(' » et « '));

	function sortDays(list: PickedDay[]): PickedDay[] {
		return [...list].sort((a, b) => a.date.localeCompare(b.date));
	}

	function toggleKind(date: string, kind: PickerServiceKind, on: boolean) {
		days = days.map((day) => {
			if (day.date !== date) return day;
			return {
				date,
				kinds: on
					? sortedKinds([...day.kinds, kind])
					: day.kinds.filter((candidate) => candidate !== kind),
			};
		});
	}

	const sortedDays = $derived(sortDays(days));

	function allHave(kind: PickerServiceKind): boolean {
		return sortedDays.length > 0 && sortedDays.every((day) => day.kinds.includes(kind));
	}

	function someHave(kind: PickerServiceKind): boolean {
		return sortedDays.some((day) => day.kinds.includes(kind));
	}

	function toggleAll(kind: PickerServiceKind, on: boolean) {
		days = sortedDays.map((day) => ({
			date: day.date,
			kinds: on
				? sortedKinds([...day.kinds, kind])
				: day.kinds.filter((candidate) => candidate !== kind),
		}));
	}

	// "Tous les jours" checkboxes show a mixed state when only some Days
	// offer the meal.
	let lunchAllEl: HTMLInputElement | undefined = $state();
	let dinnerAllEl: HTMLInputElement | undefined = $state();
	$effect(() => {
		const lunch = someHave('lunch');
		const dinner = someHave('dinner');
		if (lunchAllEl) lunchAllEl.indeterminate = lunch && !allHave('lunch');
		if (dinnerAllEl) dinnerAllEl.indeterminate = dinner && !allHave('dinner');
	});

	// The Event's window follows from its first and last Day (ADR 0005).
	const summary = $derived.by(() => {
		if (sortedDays.length === 0) return null;
		const first = formatDay(sortedDays[0].date, { day: 'numeric', month: 'long', year: 'numeric' });
		const last = formatDay(
			sortedDays[sortedDays.length - 1].date,
			{ day: 'numeric', month: 'long', year: 'numeric' }
		);
		const span = sortedDays.length === 1
			? `1 jour sélectionné — l'événement se tiendra le ${first}.`
			: `${sortedDays.length} jours sélectionnés — du ${first} au ${last}.`;
		return `${span} Les dates de début et de fin de l'événement en sont dérivées.`;
	});

	// The form's enhance handler focuses here when the Days are invalid:
	// the first Day without a meal, else the calendar button.
	let wrapperEl: HTMLDivElement | undefined = $state();

	export function focus() {
		const mealless = sortedDays.find((day) => day.kinds.length === 0);
		const target =
			(mealless && document.getElementById(`${idPrefix}-${mealless.date}-lunch`)) ||
			wrapperEl?.querySelector<HTMLElement>('[data-days-trigger]') ||
			wrapperEl;
		target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
		target?.focus({ preventScroll: true });
	}
</script>

<div bind:this={wrapperEl} id={idPrefix} tabindex="-1" class="space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 rounded-lg">
	<div>
		<span class="block text-sm font-medium text-foreground-alt mb-1">
			Jours de l'événement <span class="text-red-700 dark:text-red-300">*</span>
		</span>
		<p class="text-xs text-muted-foreground">
			Sélectionnez chaque date où l'événement a lieu — des dates non consécutives sont permises.
			Un jour nouvellement sélectionné est coché «&nbsp;{newDayKindsLabel}&nbsp;» par défaut.
		</p>
	</div>

	<!-- Month calendar, in a popover so it only takes room while picking.
	     It holds no form fields (the hidden `days` input is outside), so
	     the popover unmounting it when closed is safe. -->
	<Popover.Root bind:open={calendarOpen}>
		<Popover.Trigger
			data-days-trigger
			class="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border border-border-input rounded-lg text-foreground hover:bg-muted transition-colors cursor-pointer"
		>
			<CalendarDays size={16} aria-hidden="true" />
			{sortedDays.length === 0 ? 'Choisir les jours' : 'Ajouter ou retirer des jours'}
		</Popover.Trigger>
		<!-- Portalled above any dialog hosting the picker (« Dupliquer »). -->
		<Popover.Portal>
		<Popover.Content
			side="bottom"
			align="start"
			sideOffset={8}
			data-days-calendar
			class="back-office z-[10000] w-[min(28rem,calc(100vw-2rem))] border border-border-input rounded-lg p-4 bg-background shadow-lg"
		>
			<div class="flex items-center justify-between mb-3">
				<button
					type="button"
					onclick={() => shiftMonth(-1)}
					aria-label="Mois précédent"
					class="inline-flex items-center justify-center size-8 rounded-md text-foreground-alt hover:text-foreground hover:bg-muted transition-colors"
				>
					<ChevronLeft size={18} />
				</button>
				<span class="text-sm font-medium">{monthLabel()}</span>
				<button
					type="button"
					onclick={() => shiftMonth(1)}
					aria-label="Mois suivant"
					class="inline-flex items-center justify-center size-8 rounded-md text-foreground-alt hover:text-foreground hover:bg-muted transition-colors"
				>
					<ChevronRight size={18} />
				</button>
			</div>

			<div bind:this={gridEl} class="grid grid-cols-7 gap-1 text-center" role="group" aria-label="Calendrier — jours de l'événement">
				{#each WEEKDAY_LABELS as weekday}
					<span class="text-xs text-muted-foreground py-1">{weekday}</span>
				{/each}
				{#each cells as cell, i}
					{#if cell}
						{@const picked = dayByKey(cell.key)}
						<button
							type="button"
							data-day={cell.key}
							tabindex={cell.key === focusKey ? 0 : -1}
							aria-pressed={Boolean(picked)}
							aria-label={plain(longDay(cell.key))}
							onclick={() => toggleDay(cell.key)}
							onkeydown={(event) => onDayKeydown(event, cell.key)}
							class="h-9 w-full text-sm rounded-md transition-colors cursor-pointer {picked
								? 'bg-foreground text-background font-semibold'
								: 'text-foreground hover:bg-muted'}"
						>
							{cell.day}
						</button>
					{:else}
						<span aria-hidden="true"></span>
					{/if}
				{/each}
			</div>

			<div class="mt-3 flex items-center justify-between">
				<button
					type="button"
					onclick={() => (view = monthOf(todayKey()))}
					class="text-xs text-foreground-alt hover:text-foreground font-medium cursor-pointer"
				>
					Revenir au mois en cours
				</button>
				<Popover.Close
					class="px-3 py-1.5 text-sm font-medium rounded-md bg-foreground text-background hover:bg-foreground/90 transition-colors cursor-pointer"
				>
					Terminé
				</Popover.Close>
			</div>
		</Popover.Content>
		</Popover.Portal>
	</Popover.Root>

	<!-- Meals per Day, with the "tous les jours" shortcut -->
	<div class="space-y-2">
		<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
			<span class="text-sm font-medium text-foreground-alt">Repas par jour</span>
			<div class="flex flex-wrap gap-4">
				<label for="{idPrefix}-lunch-all" class="inline-flex items-center gap-2 text-sm cursor-pointer">
					<input
						id="{idPrefix}-lunch-all"
						bind:this={lunchAllEl}
						type="checkbox"
						checked={allHave('lunch')}
						onchange={(event) => toggleAll('lunch', event.currentTarget.checked)}
						class="w-4 h-4 text-foreground border-border-input rounded focus:ring-foreground cursor-pointer"
					/>
					Déjeuner — tous les jours
				</label>
				<label for="{idPrefix}-dinner-all" class="inline-flex items-center gap-2 text-sm cursor-pointer">
					<input
						id="{idPrefix}-dinner-all"
						bind:this={dinnerAllEl}
						type="checkbox"
						checked={allHave('dinner')}
						onchange={(event) => toggleAll('dinner', event.currentTarget.checked)}
						class="w-4 h-4 text-foreground border-border-input rounded focus:ring-foreground cursor-pointer"
					/>
					Dîner — tous les jours
				</label>
			</div>
		</div>

		{#if sortedDays.length === 0}
			<p class="text-sm text-muted-foreground">Aucun jour sélectionné pour le moment.</p>
		{:else}
			<ul class="max-h-52 overflow-y-auto divide-y divide-border-card border border-border-input rounded-lg">
				{#each sortedDays as day (day.date)}
					<li class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5">
						<span class="text-sm">{capital(longDay(day.date))}</span>
						<span class="flex items-center gap-4">
							<label for="{idPrefix}-{day.date}-lunch" class="inline-flex items-center gap-1.5 text-sm cursor-pointer">
								<input
									id="{idPrefix}-{day.date}-lunch"
									type="checkbox"
									checked={day.kinds.includes('lunch')}
									onchange={(event) => toggleKind(day.date, 'lunch', event.currentTarget.checked)}
									class="w-4 h-4 text-foreground border-border-input rounded focus:ring-foreground cursor-pointer"
								/>
								Déjeuner
							</label>
							<label for="{idPrefix}-{day.date}-dinner" class="inline-flex items-center gap-1.5 text-sm cursor-pointer">
								<input
									id="{idPrefix}-{day.date}-dinner"
									type="checkbox"
									checked={day.kinds.includes('dinner')}
									onchange={(event) => toggleKind(day.date, 'dinner', event.currentTarget.checked)}
									class="w-4 h-4 text-foreground border-border-input rounded focus:ring-foreground cursor-pointer"
								/>
								Dîner
							</label>
							<button
								type="button"
								onclick={() => toggleDay(day.date)}
								class="text-sm text-red-700 dark:text-red-300 hover:text-red-700 dark:hover:text-red-300 font-medium cursor-pointer"
							>
								Retirer
							</button>
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#if summary}
		<p class="text-xs text-muted-foreground">{summary}</p>
	{/if}

	<input type="hidden" name="days" value={JSON.stringify(sortedDays)} />
</div>
