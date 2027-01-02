<script lang="ts">
	// « Projets » as a register (board P1), in ink on white: the upcoming
	// Events as a plain list, then the projects, newest first. Each project is
	// a header row (year, title, dates and place), its first Recap sentence
	// beside up to three credits, then one row of photographs (the cover first).
	import { t, locale } from 'svelte-i18n';
	import { localizedText, firstSentence } from '#lib/utils/event-text.ts';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { naturalSize } from '#lib/actions/natural-size.ts';
	import { eventPhotosOf, projectStream } from '#lib/utils/event-photos.ts';
	import { creditsOf, pageLang } from '#lib/utils/event-page.ts';
	import { datesOf, placeOf, titleOf, yearOf } from '#lib/components/home/home.ts';
	import type { EventWithMedia } from '#lib/types/events.ts';

	let { events }: { events: EventWithMedia[] } = $props();

	const now = Date.now();
	const isUpcoming = (e: EventWithMedia) => {
		const end = e.endDate ? new Date(e.endDate) : e.startDate ? new Date(e.startDate) : null;
		return end !== null && end.getTime() > now;
	};
	const upcoming = $derived(events.filter(isUpcoming).reverse());
	const past = $derived(events.filter((e) => !isUpcoming(e)));

	/** The photographs of a project's row: its cover first, videos left out. */
	const photosOf = (e: EventWithMedia) => projectStream(e.coverMedia, e.media).filter((m) => m.type !== 'video');

	// Whether each project's cover is wider than tall, read once it has loaded.
	// Until then a project is treated as portrait (four squares).
	let landscape: Record<string, boolean> = $state({});

	const mono = 'font-mono text-xs font-medium tracking-[0.02em] text-[#767676] md:text-[13px]';
</script>

<!-- A wide cover: three photographs at 3:2 (one on a phone). A tall one: four squares (two at 4:5 on a phone). -->
{#snippet photographs(e: EventWithMedia)}
	{@const wide = landscape[e.id] === true}
	{@const photos = photosOf(e).slice(0, wide ? 3 : 4)}
	{#if photos.length}
		<div class="mt-[18px] grid gap-1.5 md:mt-8 md:gap-2 {wide ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-2 md:grid-cols-4'}">
			{#each photos as photo, i (photo.id)}
				<a
					href="/events/{e.id}"
					tabindex={-1}
					class="block transition-opacity hover:opacity-80 {i >= (wide ? 1 : 2) ? 'hidden md:block' : ''}"
					use:naturalSize={(width, height) => {
						if (i === 0) landscape[e.id] = width > height;
					}}
				>
					<img
						src={photo.url}
						alt={mediaAlt(photo, $locale, titleOf(e, $locale))}
						loading="lazy"
						class="block w-full object-cover {wide ? 'aspect-[3/2]' : 'aspect-[4/5] md:aspect-square md:object-[50%_8%]'}"
					/>
				</a>
			{/each}
		</div>
	{/if}
{/snippet}

{#if upcoming.length}
	<section class="mb-14 md:mb-20">
		<h2 class="{mono} mb-4 uppercase">{$t('events.page.comingUp')}</h2>
		<ul class="m-0 list-none border-b border-foreground p-0">
			{#each upcoming as e (e.id)}
				<li class="border-t border-foreground">
					<a href="/events/{e.id}" class="group grid gap-1 py-5 md:grid-cols-[96px_minmax(0,1fr)_auto] md:items-baseline md:gap-8">
						<span class={mono}>{yearOf(e)}</span>
						<span class="font-serif text-3xl leading-tight decoration-1 underline-offset-[6px] group-hover:underline md:text-4xl">{titleOf(e, $locale)}</span>
						<span class="text-foreground-alt md:text-right">{datesOf(e, $locale)}{placeOf(e, $locale) ? `, ${placeOf(e, $locale)}` : ''}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<ol class="m-0 list-none p-0">
	{#each past as e (e.id)}
		{@const lang = pageLang($locale)}
		{@const recap = firstSentence(localizedText(e.recapEn, e.recapFr, lang)).first}
		{@const credits = creditsOf(e.collaborators, lang).slice(0, 3)}
		{@const total = eventPhotosOf(e.media).length}
		{@const place = placeOf(e, $locale)}
		<li class="border-t border-foreground pt-5 pb-7 md:pt-[30px] md:pb-11">
			<a href="/events/{e.id}" class="group grid gap-1.5 md:grid-cols-[96px_minmax(0,1fr)_auto] md:items-baseline md:gap-x-8 md:gap-y-0">
				<span class={mono}>{yearOf(e)}</span>
				<h2 class="m-0 font-serif text-4xl leading-[1.02] font-normal decoration-1 underline-offset-[6px] group-hover:underline md:text-[64px]">
					{titleOf(e, $locale)}
				</h2>
				<span class="text-foreground-alt md:text-right"
					>{datesOf(e, $locale)}{#if place}<span class="md:hidden">{" · "}</span><br class="hidden md:block" />{place}{/if}</span
				>
			</a>

			<div class="mt-3 grid gap-3.5 md:mt-[22px] md:grid-cols-[96px_minmax(0,6fr)_minmax(0,5fr)] md:items-start md:gap-x-8">
				<span class="hidden md:block"></span>
				<p class="m-0 max-w-[22em] font-serif text-xl leading-[1.3] text-foreground-alt italic md:text-[26px]">{recap}</p>
				{#if credits.length}
					<dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-[18px] gap-y-2 text-[15px] leading-[1.45] md:text-base">
						{#each credits as credit (credit.name)}
							{#if credit.role}
								<dt class="pt-[3px] text-xs font-medium tracking-[0.15em] whitespace-nowrap text-[#767676] uppercase">{credit.role}</dt>
								<dd class="m-0">{credit.name}</dd>
							{:else}
								<dd class="col-span-2 m-0">{credit.name}</dd>
							{/if}
						{/each}
					</dl>
				{/if}
			</div>

			{@render photographs(e)}

			<p class="mt-3 mb-0 font-medium md:mt-[18px]">
				<a href="/events/{e.id}" class="underline decoration-1 underline-offset-4 hover:opacity-70">{$t('events.index.seeProject')}</a> →
				<span class="ml-2.5 {mono}">{$t('events.index.photographs', { values: { count: total } })}</span>
			</p>
		</li>
	{/each}
</ol>
