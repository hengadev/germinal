<script lang="ts">
	// « Projets » as a contact sheet (board P3): the upcoming Events as a plain
	// list, then the projects, newest first. Each project is a header row, one
	// row of up to four photographs (the cover first), its first Recap sentence
	// and up to three credits. Everything is on black.
	import { t, locale } from 'svelte-i18n';
	import { localizedText, firstSentence } from '#lib/utils/event-text.ts';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { eventPhotosOf, projectStream } from '#lib/utils/event-photos.ts';
	import { creditsOf, pageLang } from '#lib/utils/event-page.ts';
	import { datesOf, placeOf, titleOf, yearOf } from '#lib/components/home/home.ts';
	import type { EventWithMedia } from '#lib/types/events.ts';

	let { events }: { events: EventWithMedia[] } = $props();

	const MAX_PHOTOS = 4;
	const COLS = ['', 'md:grid-cols-1', 'md:grid-cols-2', 'md:grid-cols-3', 'md:grid-cols-4'];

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

	const pad = (n: number) => String(n).padStart(2, '0');
	const label = 'font-mono text-[11px] font-medium tracking-[0.02em] text-white/65';
</script>

{#snippet photographs(e: EventWithMedia)}
	{@const wide = landscape[e.id] === true}
	{@const photos = photosOf(e).slice(0, wide ? 3 : MAX_PHOTOS)}
	{@const total = eventPhotosOf(e.media).length}
	{@const count = photos.length}
	<div class="grid gap-x-[10px] gap-y-3 {count === 1 ? 'grid-cols-1' : 'grid-cols-2'} {COLS[count] ?? ''}">
		{#each photos as photo, i (photo.id)}
			<a
				href="/events/{e.id}"
				class="group block {count === 3 && i === 0 ? 'col-span-2 md:col-span-1' : ''}"
			>
				<img
					src={photo.url}
					alt={mediaAlt(photo, $locale, titleOf(e, $locale))}
					loading="lazy"
					onload={i === 0
						? (event) => {
								const img = event.currentTarget as HTMLImageElement;
								landscape[e.id] = img.naturalWidth > img.naturalHeight;
							}
						: undefined}
					class="block w-full object-cover {wide ? 'aspect-[3/2]' : 'aspect-square'} transition-opacity group-hover:opacity-80"
				/>
				<span class="mt-1.5 block {label}">{pad(i + 1)} / {pad(total)}</span>
			</a>
		{/each}
	</div>
{/snippet}

<div class="text-white">
	{#if upcoming.length}
		<section class="mb-20">
			<h2 class="{label} mb-4 uppercase">{$t('events.page.comingUp')}</h2>
			<ul class="border-t border-white">
				{#each upcoming as e (e.id)}
					<li class="border-b border-white/25">
						<a href="/events/{e.id}" class="grid gap-1 py-5 md:grid-cols-[96px_minmax(0,1fr)_auto] md:items-baseline md:gap-8">
							<span class="font-mono text-[13px] text-white/65">{yearOf(e)}</span>
							<span class="font-serif text-3xl leading-tight md:text-4xl">{titleOf(e, $locale)}</span>
							<span class="text-white/65 md:text-right">{datesOf(e, $locale)}{placeOf(e, $locale) ? `, ${placeOf(e, $locale)}` : ''}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#each past as e (e.id)}
		{@const lang = pageLang($locale)}
		{@const recap = firstSentence(localizedText(e.recapEn, e.recapFr, lang)).first}
		{@const credits = creditsOf(e.collaborators).slice(0, 3)}
		{@const total = eventPhotosOf(e.media).length}
		<article class="mb-20">
			<a
				href="/events/{e.id}"
				class="grid gap-2 border-t border-white py-6 md:grid-cols-[96px_minmax(0,1fr)_auto] md:items-baseline md:gap-8 md:py-7"
			>
				<span class="font-mono text-[13px] text-white/65">{yearOf(e)}</span>
				<h2 class="font-serif text-4xl leading-[1.02] md:text-[60px]">{titleOf(e, $locale)}</h2>
				<span class="text-white/65 md:text-right">{datesOf(e, $locale)}{#if placeOf(e, $locale)}<br />{placeOf(e, $locale)}{/if}</span>
			</a>

			{@render photographs(e)}

			<div class="mt-7 grid gap-8 md:grid-cols-[96px_minmax(0,6fr)_minmax(0,5fr)] md:items-start">
				<span class="hidden md:block"></span>
				<p class="max-w-[22em] font-serif text-2xl italic leading-[1.3] md:text-[26px]">{recap}</p>
				<div>
					{#if credits.length}
						<dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-[18px] gap-y-2 text-base leading-[1.45]">
							{#each credits as credit (credit.name)}
								{#if credit.role}
									<dt class="whitespace-nowrap pt-[3px] text-xs font-medium tracking-[0.15em] text-white/65 uppercase">{credit.role}</dt>
									<dd class="m-0">{credit.name}</dd>
								{:else}
									<dd class="col-span-2 m-0">{credit.name}</dd>
								{/if}
							{/each}
						</dl>
					{/if}
					<p class="mt-5 font-medium">
						<a href="/events/{e.id}" class="underline-offset-4 hover:underline">{$t('events.index.seeProject')} →</a>
						<span class="ml-2.5 {label}">{$t('events.index.photographs', { values: { count: total } })}</span>
					</p>
				</div>
			</div>
		</article>
	{/each}
</div>
