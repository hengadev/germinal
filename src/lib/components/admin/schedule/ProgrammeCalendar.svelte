<script lang="ts">
	// The calendar the Event's Days are picked on.
	// - Tap a free date: it becomes a Day of the Event.
	// - Tap a Day: selects it, to make it an exception (Shift: a run).
	// - Tap a weekday heading: selects every such Day.
	// - « Ajouter une période »: tap the first then the last date, keeping
	//   only the weekdays ticked. Works the same with a finger or a mouse.
	// - With the keyboard: the arrows, Home and End; with Shift, the Days passed are selected.
	// - With a mouse, dragging across dates also adds them (from a Day:
	//   removes them).
	// Without `editable` (« Menus & tarifs »), Days are only selected.
	import { tick, untrack } from 'svelte';
	import { CalendarRange, ChevronLeft, ChevronRight, X } from '@lucide/svelte';
	import { WEEKDAYS, datesBetween, frDay, frMonth, weekdayOf, type Programme } from './programme.svelte';
	import MealsQuestion from './MealsQuestion.svelte';
	import { capital, plain } from '#lib/utils/french-dates.ts';

	let {
		programme,
		selected = $bindable([]),
		editable = true,
		reserved = {},
		label,
	}: {
		programme: Programme;
		selected?: string[];
		editable?: boolean;
		/** Confirmed Reservations to come, by Day: the limits, known before editing. */
		reserved?: Record<string, number>;
		/** A word or two in a Day, where there is room: what is served. */
		label?: (date: string) => string;
	} = $props();

	const booked = (date: string) => {
		const count = reserved[date] ?? 0;
		return count === 0 ? '' : `, ${count} réservation${count > 1 ? 's' : ''}`;
	};

	// Opens on the Event's first month, or this month for a new Event.
	const start = untrack(() => programme.days[0]) ?? new Date().toISOString().slice(0, 10);
	let year = $state(Number(start.slice(0, 4)));
	let month = $state(Number(start.slice(5, 7)) - 1);

	function shift(n: number) {
		const d = new Date(Date.UTC(year, month + n, 1));
		year = d.getUTCFullYear();
		month = d.getUTCMonth();
	}

	const cells = $derived.by(() => {
		const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
		const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
		const key = (day: number) => `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
		return [...Array(lead).fill(null), ...Array.from({ length: count }, (_, j) => key(j + 1))] as (string | null)[];
	});

	const today = new Date().toISOString().slice(0, 10);
	const inEvent = (date: string) => programme.days.includes(date);

	// ── « Ajouter une période » ──
	let period: { weekdays: number[]; first: string | null } | null = $state(null);
	let hovered: string | null = $state(null);

	function togglePeriodWeekday(day: number) {
		if (!period) return;
		period.weekdays = period.weekdays.includes(day) ? period.weekdays.filter((d) => d !== day) : [...period.weekdays, day];
	}

	// ── The first date ──
	// Kept until the answer: nothing is created before, and Escape leaves the calendar as it was.
	let waiting = $state.raw<string[]>([]);
	let asking = $state(false);

	function add(picked: string[], from: string) {
		const dates = picked.filter((date) => !programme.isTooLate(date));
		if (!programme.unchosen || programme.days.length > 0 || dates.length === 0) {
			programme.addDays(dates);
			period = null;
			return;
		}
		waiting = dates;
		// Where the window gives the keyboard back; a drag never took it.
		grid?.querySelector<HTMLElement>(`[data-date="${from}"]`)?.focus();
		asking = true;
	}

	// ── Mouse drag ──
	let drag = $state<{ anchor: string; current: string; adding: boolean } | null>(null);

	const preview = $derived.by(() => {
		if (period?.first && hovered) {
			const [a, b] = [period.first, hovered].sort();
			return { dates: datesBetween(a, b, period.weekdays), adding: true };
		}
		if (drag && drag.anchor !== drag.current) {
			const [a, b] = [drag.anchor, drag.current].sort();
			return { dates: datesBetween(a, b, [0, 1, 2, 3, 4, 5, 6]), adding: drag.adding };
		}
		return null;
	});

	function down(date: string, event: PointerEvent) {
		// A finger scrolls the page; only a mouse drags.
		if (!editable || event.pointerType !== 'mouse' || event.button !== 0 || period) return;
		event.preventDefault();
		drag = { anchor: date, current: date, adding: !inEvent(date) };
	}

	// The click that ends a drag must not also tap.
	let suppressClick = false;

	function up() {
		if (!drag) return;
		const { anchor, current, adding } = drag;
		const dates = preview?.dates ?? [];
		drag = null;
		if (anchor === current) return; // a click: handled by `tap`
		suppressClick = true;
		if (adding) add(dates, current);
		else remove(dates.filter(inEvent));
	}

	function tap(date: string, shiftKey: boolean) {
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		if (period) {
			if (!period.first) period.first = date;
			else {
				const [a, b] = [period.first, date].sort();
				add(datesBetween(a, b, period.weekdays), date);
			}
			return;
		}
		if (!inEvent(date)) {
			if (editable) add([date], date);
			return;
		}
		const last = selected.at(-1);
		if (shiftKey && last && !selected.includes(date)) {
			const [a, b] = [last, date].sort();
			selected = [...new Set([...selected, ...programme.days.filter((d) => d >= a && d <= b)])];
			return;
		}
		selected = selected.includes(date) ? selected.filter((d) => d !== date) : [...selected, date];
	}

	function remove(dates: string[]) {
		programme.removeDays(dates);
		selected = selected.filter((d) => !dates.includes(d));
	}

	function selectWeekday(day: number) {
		const matching = programme.days.filter((d) => weekdayOf(d) === day);
		const all = matching.length > 0 && matching.every((d) => selected.includes(d));
		selected = all ? selected.filter((d) => !matching.includes(d)) : [...new Set([...selected, ...matching])];
	}

	let grid: HTMLDivElement | undefined = $state();

	/** Focus the calendar (a Day blocks the save). */
	export function focus() {
		grid?.querySelector<HTMLElement>(`[data-date="${stop}"]`)?.focus();
	}

	// ── The keyboard ──
	// The dates are one stop of Tab: the arrows go from one to the next.
	let reached = $state<string | null>(null);
	const stop = $derived.by(() => {
		const shown = (date: string | undefined | null) => (date && cells.includes(date) ? date : null);
		return (
			shown(reached) ??
			shown(selected.find((date) => cells.includes(date))) ??
			(editable ? shown(today) : shown(programme.days.find((date) => cells.includes(date)))) ??
			cells.find((date) => date !== null)
		);
	});

	const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

	async function move(date: string, event: KeyboardEvent) {
		const next = new Date(`${date}T12:00:00Z`);
		if (event.key in STEPS) next.setUTCDate(next.getUTCDate() + STEPS[event.key]);
		else if (event.key === 'Home') next.setUTCDate(1);
		else if (event.key === 'End') next.setUTCMonth(next.getUTCMonth() + 1, 0);
		else return;
		event.preventDefault();
		const to = next.toISOString().slice(0, 10);
		if (event.shiftKey) {
			const [a, b] = [date, to].sort();
			selected = [...new Set([...selected, ...programme.days.filter((d) => d >= a && d <= b)])];
		}
		reached = to;
		year = next.getUTCFullYear();
		month = next.getUTCMonth();
		await tick();
		grid?.querySelector<HTMLElement>(`[data-date="${to}"]`)?.focus();
	}

	function cellClass(date: string): string {
		const isDay = inEvent(date);
		if (preview?.dates.includes(date)) {
			return preview.adding
				? 'border-2 border-dashed border-foreground bg-accent text-foreground'
				: 'border-2 border-dashed border-red-400 bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300';
		}
		if (!isDay) {
			if (!editable || programme.isTooLate(date)) return 'border border-transparent bg-background/50 text-muted-foreground/60 cursor-default';
			return period?.first === date
				? 'border-2 border-foreground text-foreground'
				: 'border border-transparent bg-background text-foreground hover:border-foreground/50';
		}
		const ring = selected.includes(date) ? 'ring-2 ring-foreground ring-offset-2 ring-offset-muted' : '';
		// An exception is a ring of ink around white, where the other Days are full.
		return programme.isCustom(date)
			? `border-2 border-foreground bg-background text-foreground hover:bg-accent ${ring}`
			: `border border-foreground bg-foreground text-background hover:bg-foreground/85 ${ring}`;
	}
</script>

<svelte:window onpointerup={up} onpointercancel={() => (drag = null)} />

<div class="select-none">
	<!-- Month and the period tool -->
	<div class="flex items-center justify-between gap-1 pb-3">
		<div class="flex max-sm:flex-1 max-sm:justify-between items-center gap-1 sm:gap-2">
			<button type="button" onclick={() => shift(-1)} aria-label="Mois précédent" class="grid size-11 place-items-center rounded-full sm:bg-background hover:bg-accent cursor-pointer">
				<ChevronLeft size={18} />
			</button>
			<h3 class="min-w-36 text-center font-serif text-[1.3rem] leading-tight whitespace-nowrap sm:min-w-44 sm:text-[1.45rem] lg:text-[1.75rem]" aria-live="polite">{capital(frMonth(year, month))}</h3>
			<button type="button" onclick={() => shift(1)} aria-label="Mois suivant" class="grid size-11 place-items-center rounded-full sm:bg-background hover:bg-accent cursor-pointer">
				<ChevronRight size={18} />
			</button>
		</div>
		{#if editable}
			<button
				type="button"
				aria-pressed={period !== null}
				onclick={() => (period = period ? null : { weekdays: [0, 1, 2, 3, 4, 5, 6], first: null })}
				aria-label="Ajouter une période"
				title="Ajouter une période"
				class="inline-flex h-11 max-sm:w-11 items-center justify-center gap-2 sm:px-5 text-sm font-medium rounded-full transition-colors cursor-pointer {period
					? 'bg-foreground text-background'
					: 'bg-background hover:bg-accent'}"
			>
				<CalendarRange size={18} strokeWidth={1.5} aria-hidden="true" />
				<span class="max-sm:hidden">Ajouter une période</span>
			</button>
		{/if}
	</div>

	{#if period}
		<div class="mb-3 rounded-lg bg-background px-4 py-3 text-sm space-y-2" aria-live="polite">
			<p class="text-foreground">
				{period.first ? `Du ${frDay(period.first)} — touchez maintenant le dernier jour.` : 'Touchez le premier jour de la période.'}
			</p>
			<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
				<span class="text-xs text-foreground-alt">Seulement les</span>
				<div class="flex gap-1 max-sm:w-full">
					{#each WEEKDAYS as weekday (weekday.day)}
						<button
							type="button"
							aria-pressed={period.weekdays.includes(weekday.day)}
							aria-label={weekday.long}
							onclick={() => togglePeriodWeekday(weekday.day)}
							class="size-8 max-sm:h-11 max-sm:min-w-0 max-sm:flex-1 rounded-md text-xs font-medium border transition-colors cursor-pointer {period.weekdays.includes(weekday.day)
								? 'bg-foreground text-background border-foreground'
								: 'border-border-input bg-background text-foreground-alt'}"
						>
							{weekday.short}
						</button>
					{/each}
				</div>
				<button type="button" onclick={() => (period = null)} class="ml-auto text-xs underline underline-offset-2 text-foreground-alt hover:text-foreground cursor-pointer">
					Annuler
				</button>
			</div>
		</div>
	{/if}

	<div bind:this={grid} class="grid grid-cols-7 gap-1 sm:gap-1.5">
		{#each WEEKDAYS as weekday (weekday.day)}
			<button
				type="button"
				onclick={() => selectWeekday(weekday.day)}
				title="Sélectionner tous les {weekday.long}s"
				class="py-1.5 text-xs font-medium text-foreground-alt rounded-md hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<span class="sm:hidden">{weekday.long.slice(0, 2)}</span><span class="hidden sm:inline">{weekday.long.slice(0, 3)}.</span>
			</button>
		{/each}

		{#each cells as date, i (date ?? `blank-${i}`)}
			{#if date === null}
				<span aria-hidden="true"></span>
			{:else}
				{@const isDay = inEvent(date)}
				{@const words = isDay ? (label?.(date) ?? '') : ''}
				<div
					role="button"
					data-date={date}
					tabindex={date === stop ? 0 : -1}
					onfocus={() => (reached = date)}
					aria-pressed={isDay && selected.includes(date)}
					aria-disabled={!isDay && programme.isTooLate(date) ? 'true' : undefined}
					aria-label="{plain(frDay(date, 'long'))}{isDay ? (programme.isCustom(date) ? ', exception' : ', suit le programme') : editable && !programme.isTooLate(date) ? ', ajouter' : ''}{booked(date)}"
					onpointerdown={(e) => down(date, e)}
					onpointerenter={() => {
						hovered = date;
						if (drag) drag.current = date;
					}}
					onpointerleave={() => hovered === date && (hovered = null)}
					onclick={(e) => tap(date, e.shiftKey)}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							tap(date, e.shiftKey);
						} else if ((e.key === 'Delete' || e.key === 'Backspace') && isDay && editable) remove([date]);
						else void move(date, e);
					}}
					class="group relative h-11 {label ? 'sm:h-16 xl:h-[4.6rem]' : 'sm:h-13'} rounded-[0.95rem] sm:rounded-[1.15rem] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-1 {cellClass(date)}"
				>
					<span class="absolute inset-0 flex items-center justify-center {reserved[date] ? 'pb-3' : ''} {label ? 'sm:items-start sm:justify-start sm:px-2.5 sm:pt-2' : ''} font-serif text-xl leading-none tabular-nums {date === today ? 'underline underline-offset-4' : ''}">
						{Number(date.slice(8))}
					</span>
					{#if words}
						<!-- On a phone it does not fit: the list under the calendar says it. -->
						<span aria-hidden="true" class="max-sm:hidden absolute inset-x-2.5 bottom-2 truncate text-xs leading-tight">{words}</span>
					{/if}
					{#if reserved[date]}
						<!-- Said in full in the cell's name. On a phone the word does not fit: it is under the calendar. -->
						<span aria-hidden="true" class="absolute bottom-1 inset-x-0 text-center whitespace-nowrap text-xs leading-none tabular-nums">{reserved[date]}<span class="max-sm:hidden">&nbsp;rés.</span></span>
					{/if}
					{#if isDay && editable}
						<button
							type="button"
							onpointerdown={(e) => e.stopPropagation()}
							onclick={(e) => {
								e.stopPropagation();
								remove([date]);
							}}
							aria-label="Retirer le {plain(frDay(date, 'long'))}"
							title="Retirer ce jour"
							class="absolute -right-1.5 -top-1.5 z-10 hidden [@media(hover:hover)]:group-hover:inline-flex items-center justify-center size-5 rounded-full bg-background border border-border-input text-foreground-alt hover:text-red-600 dark:hover:text-red-300 hover:border-red-400 cursor-pointer"
						>
							<X size={11} />
						</button>
					{/if}
				</div>
			{/if}
		{/each}
	</div>
</div>

<MealsQuestion
	bind:isOpen={asking}
	onanswer={(kinds) => {
		programme.serve(kinds);
		programme.addDays(waiting);
		period = null;
	}}
/>
