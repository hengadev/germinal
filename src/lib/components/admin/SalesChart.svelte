<script lang="ts">
	/**
	 * What was paid online, one bar per day or per week, in one currency. The
	 * amount of a bar shows with a mouse, a finger or the arrows, at a place kept
	 * for it; a screen reader also has the same figures as a table.
	 */
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { scaleTop, shortDay, type SalesBar } from '#lib/utils/sales-days.ts';

	let { bars, currency, by }: { bars: SalesBar[]; currency: string; by: 'day' | 'week' } = $props();

	const money = (cents: number) => formatCurrency(cents, currency, 'fr-FR');

	const withYear = $derived(bars[0]?.start.slice(0, 4) !== bars.at(-1)?.start.slice(0, 4));
	const nameOf = (bar: SalesBar) => `${by === 'week' ? 'semaine du ' : ''}${shortDay(bar.start, withYear)}`;
	const readingOf = (bar: SalesBar) => `${nameOf(bar)} : ${money(bar.amount)}`;

	const total = $derived(bars.reduce((sum, bar) => sum + bar.amount, 0));
	const top = $derived(scaleTop(Math.max(0, ...bars.map((bar) => bar.amount))));
	/** The first, the middle and the last date, each once. */
	const dates = $derived(
		[...new Set([0, Math.floor((bars.length - 1) / 2), bars.length - 1])].map((index) => bars[index]).filter(Boolean)
	);

	let pointed = $state<number | null>(null);
	const current = $derived(pointed === null ? undefined : bars[pointed]);
	/** Where the arrows start from: the last bar, today's. */
	const at = $derived(current ? (pointed as number) : bars.length - 1);

	const within = (index: number) => Math.min(bars.length - 1, Math.max(0, index));

	// The whole plot is the target: a bar can be a pixel wide.
	function point(event: PointerEvent) {
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		pointed = within(Math.floor(((event.clientX - box.left) / (box.width || 1)) * bars.length));
	}

	function leave(event: PointerEvent) {
		// A finger leaves as soon as it is lifted: what it read stays.
		if (event.pointerType === 'mouse' && document.activeElement !== event.currentTarget) pointed = null;
	}

	function move(event: KeyboardEvent) {
		const keys: Record<string, number> = {
			ArrowLeft: at - 1,
			ArrowDown: at - 1,
			ArrowRight: at + 1,
			ArrowUp: at + 1,
			Home: 0,
			End: bars.length - 1
		};
		if (!(event.key in keys)) return;
		event.preventDefault();
		pointed = within(keys[event.key]);
	}
</script>

<div class="relative">
	<p class="text-2xl font-bold text-foreground tabular-nums">{money(total)}</p>
	<p class="h-10 text-sm leading-5 text-foreground-alt tabular-nums" data-testid="reading">
		{current ? readingOf(current) : 'Choisissez une barre pour lire son montant.'}
	</p>

	<div class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs text-foreground-alt tabular-nums">
		<div class="-my-2 flex h-44 flex-col items-end justify-between leading-4 whitespace-nowrap" aria-hidden="true">
			<span>{money(top)}</span>
			<span>{money(top / 2)}</span>
			<span>{money(0)}</span>
		</div>
		<div
			role="slider"
			tabindex="0"
			aria-label="Payé en ligne par {by === 'week' ? 'semaine' : 'jour'}"
			aria-valuemin={1}
			aria-valuemax={bars.length}
			aria-valuenow={at + 1}
			aria-valuetext={bars[at] ? readingOf(bars[at]) : ''}
			class="relative flex h-40 cursor-crosshair touch-pan-y rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
			onpointerdown={point}
			onpointermove={point}
			onpointerleave={leave}
			onfocus={() => (pointed ??= bars.length - 1)}
			onkeydown={move}
		>
			<span class="pointer-events-none absolute inset-x-0 top-0 border-t border-border-card"></span>
			<span class="pointer-events-none absolute inset-x-0 top-1/2 border-t border-border-card"></span>
			<span class="pointer-events-none absolute inset-x-0 bottom-0 border-t border-border-card"></span>
			{#each bars as bar, index (bar.start)}
				<div class="relative flex h-full min-w-0 flex-1 items-end {bars.length <= 31 ? 'px-px' : ''} {pointed === index ? 'bg-muted' : ''}">
					<div
						class="w-full {pointed === index ? 'bg-foreground' : 'bg-foreground/70'} {bar.amount > 0 ? 'min-h-0.5' : ''}"
						style="height: {(bar.amount / top) * 100}%"
					></div>
				</div>
			{/each}
		</div>
		<div class="col-start-2 mt-2 flex justify-between gap-2 whitespace-nowrap" aria-hidden="true">
			{#each dates as bar (bar.start)}
				<span class="only:mx-auto">{shortDay(bar.start, withYear)}</span>
			{/each}
		</div>
	</div>

	<div class="sr-only">
		<table>
			<caption>Payé en ligne par {by === 'week' ? 'semaine' : 'jour'}, {currency}</caption>
			<thead>
				<tr>
					<th scope="col">{by === 'week' ? 'Semaine' : 'Jour'}</th>
					<th scope="col">Payé en ligne</th>
				</tr>
			</thead>
			<tbody>
				{#each bars as bar (bar.start)}
					<tr>
						<th scope="row">{nameOf(bar)}</th>
						<td>{money(bar.amount)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>
