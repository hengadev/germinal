<script lang="ts">
	// « À venir » as a programme (issue 091, board AV1): one row per upcoming
	// Public Event, soonest first. Each row shows the Event's price and the
	// booking state its own page shows, computed from the same schedule.
	import { ArrowRight } from '@lucide/svelte';
	import { t, locale } from 'svelte-i18n';
	import type { EventTimeLocale } from '#lib/utils/event-time.ts';
	import { bookingStateOf as bookingStateTextOf, dateBlockOf } from '#lib/utils/programme.ts';
	import { placeOf, subtitleOf, titleOf } from '#lib/components/home/home.ts';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { pageLang, priceLineOf, upcomingBookingOf, type PageDay } from '#lib/utils/event-page.ts';
	import type { EventWithMedia } from '#lib/types/events.ts';

	let { events, schedules }: { events: EventWithMedia[]; schedules: Record<string, PageDay[]> } = $props();

	const lang: EventTimeLocale = $derived(pageLang($locale));

	/** « 26–27 » on one line, then « févr. 2027 » in small caps beneath. */
	const dateBlock = (e: EventWithMedia) => dateBlockOf(e, lang);

	/** The booking state the Event's page shows, or empty when there is none to show. */
	function bookingStateOf(e: EventWithMedia): string {
		return bookingStateTextOf(upcomingBookingOf(schedules[e.id] ?? []), e, lang, $t);
	}
</script>

<ol class="border-b border-border-card">
	{#each events as e, i (e.id)}
		{@const d = dateBlock(e)}
		{@const state = bookingStateOf(e)}
		<li class="border-t {i === 0 ? 'border-foreground' : 'border-border-card'}">
			<a
				href="/events/{e.id}"
				class="group grid grid-cols-1 items-start gap-[14px] py-6 pb-7 lg:grid-cols-[280px_minmax(0,1fr)_300px] lg:items-center lg:gap-x-10 lg:py-10"
			>
				<span class="flex items-baseline gap-3 lg:block">
					<span class="block font-serif text-[44px] leading-[0.9] whitespace-nowrap lg:text-[84px]">{d.days}</span>
					<span class="block text-xs font-medium tracking-[0.15em] text-muted-foreground uppercase lg:mt-3.5">{d.month}</span>
				</span>
				{#if e.coverMedia && e.coverMedia.type !== 'video'}
					<img
						src={e.coverMedia.url}
						alt={mediaAlt(e.coverMedia, $locale, titleOf(e, $locale))}
						class="order-2 block aspect-[3/2] w-full object-cover lg:order-3"
					/>
				{:else}
					<span class="order-2 lg:order-3"></span>
				{/if}
				<span class="order-3 block lg:order-2">
					<span class="block font-serif text-[34px] leading-[1.02] lg:text-[60px]">{titleOf(e, $locale)}</span>
					{#if subtitleOf(e, $locale)}
						<span class="mt-2.5 block font-serif text-2xl italic text-foreground-alt">{subtitleOf(e, $locale)}</span>
					{/if}
					<span class="mt-2.5 block text-foreground-alt">{placeOf(e, $locale)}</span>
					<span class="mt-2.5 block font-mono text-xs font-medium tracking-[0.02em] text-muted-foreground lg:text-[13px]">
						{priceLineOf(schedules[e.id] ?? [], lang, $t)}{#if state}
							· <span class="text-foreground">{state}</span>{/if}
					</span>
					<span class="mt-4 inline-flex items-center gap-2 font-medium">
						<span class="underline decoration-border-input-hover underline-offset-4 group-hover:decoration-foreground">{$t('home.discover')}</span>
						<ArrowRight size={16} aria-hidden="true" class="transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
					</span>
				</span>
			</a>
		</li>
	{/each}
</ol>
