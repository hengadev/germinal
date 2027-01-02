<script lang="ts">
	// One past project as a full-width band, for a Portfolio of one or two
	// projects (board D). Text and the large cover sit side by side, the
	// next photographs in a row below; odd bands put the text left, even
	// bands right. The colours are three variables so a later issue can
	// tint each project.
	import { locale, t } from 'svelte-i18n';
	import { naturalSize } from '#lib/actions/natural-size.ts';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { eventPhotosOf, projectStream } from '#lib/utils/event-photos.ts';
	import { creditsOf, pageLang, paragraphsOf } from '#lib/utils/event-page.ts';
	import { firstSentence, localizedText } from '#lib/utils/event-text.ts';
	import { bandColours } from '#lib/utils/band-colours.ts';
	import type { EventWithMedia } from '#lib/types/events.ts';
	import { datesOf, placeOf, titleOf } from './home.ts';

	// The dishes of the project's Menus (issue 086), picked by the page.
	let { project, index, dishes = [] }: { project: EventWithMedia; index: number; dishes?: string[] } = $props();

	const title = $derived(titleOf(project, $locale));
	const dates = $derived(datesOf(project, $locale));
	const place = $derived(placeOf(project, $locale));
	const number = $derived(String(index + 1).padStart(2, '0'));
	const textLeft = $derived(index % 2 === 0);
	// The band's colours follow its project's tint (issue 085).
	const colours = $derived(bandColours(project.tintColor));

	const recap = $derived(localizedText(project.recapEn, project.recapFr, $locale));
	const firstParagraph = $derived(paragraphsOf(recap)[0] ?? '');
	const sentence = $derived(firstSentence(firstParagraph));
	const credits = $derived(creditsOf(project.collaborators, pageLang($locale)).slice(0, 3));

	// Every Event Photo, cover first; the band shows photographs only.
	const photoCount = $derived(eventPhotosOf(project.media).length);
	const stream = $derived(projectStream(project.coverMedia, project.media).filter((medium) => medium.type !== 'video'));
	const cover = $derived(stream[0] ?? null);

	// The cover's orientation is read in the browser; portrait until then.
	let landscape = $state(false);
	const others = $derived(stream.slice(1, 1 + (landscape ? 3 : 4)));
</script>

<section
	id={index === 0 ? 'projets' : undefined}
	class="bg-[var(--band-bg)] py-20 text-[var(--band-text)] lg:py-30 {index === 0 ? 'mt-24 lg:mt-32' : ''}"
	style="--band-bg: {colours.background}; --band-text: {colours.text}; --band-rule: {colours.rule};"
	aria-labelledby="band-{project.id}-title"
>
	<div class="mx-auto w-full max-w-[1280px] px-5 lg:px-12">
		<div class="flex justify-between gap-3 border-b border-[var(--band-rule)] pb-4 font-mono text-[12px] font-medium tracking-[0.02em] lg:text-[13px]">
			<span>{number}{dates ? ` · ${dates}` : ''}</span>
			{#if place}<span>{place}</span>{/if}
		</div>

		<div class="mt-10 flex flex-wrap gap-8 lg:mt-14 lg:gap-16 {textLeft ? 'items-end' : 'items-start'}">
			<div class="min-w-0 flex-1 basis-full lg:basis-0 {textLeft ? 'lg:order-1 lg:flex-[5]' : 'lg:order-2 lg:flex-[5]'}">
				<h2 id="band-{project.id}-title" class="font-serif text-[44px] leading-none font-normal lg:text-[88px]">{title}</h2>
				{#if sentence.first}
					<p class="mt-8 font-serif text-[20px] leading-[1.38] italic lg:text-[25px]">{sentence.first}</p>
				{/if}
				{#if sentence.rest}
					<p class="mt-5 text-base leading-relaxed lg:text-lg">{sentence.rest}</p>
				{/if}
				{#if credits.length}
					<dl class="mt-8 border-b border-[var(--band-rule)]">
						{#each credits as credit (credit.name + credit.role)}
							<div class="flex gap-5 border-t border-[var(--band-rule)] py-3">
								{#if credit.role}
									<dt class="w-28 shrink-0 pt-1 text-xs font-medium tracking-[0.15em] uppercase">{credit.role}</dt>
								{/if}
								<dd class="m-0">{credit.name}</dd>
							</div>
						{/each}
					</dl>
				{/if}
				{#if dishes.length}
					<p class="mt-8 text-xs font-medium tracking-[0.15em] uppercase">{$t('home.onTheMenu')}</p>
					<ul class="mt-3 mb-0 list-none border-b border-[var(--band-rule)] p-0">
						{#each dishes as dish, d (d)}
							<li class="border-t border-[var(--band-rule)] py-[13px] font-serif text-[25px] leading-[1.2] font-normal">{dish}</li>
						{/each}
					</ul>
				{/if}
				{#if photoCount}
					<a href="/events/{project.id}" class="mt-7 inline-block underline decoration-[var(--band-rule)] underline-offset-4 hover:decoration-current">
						{$t('home.seePhotographs', { values: { n: photoCount } })} →
					</a>
				{/if}
			</div>

			{#if cover}
				<div class="min-w-0 flex-1 basis-full lg:basis-0 {textLeft ? 'lg:order-2 lg:flex-[7]' : 'lg:order-1 lg:flex-[7]'}" use:naturalSize={(width, height) => (landscape = width > height)}>
					<img
						src={cover.url}
						alt={mediaAlt(cover, $locale, title)}
						class="block w-full object-cover {landscape ? 'aspect-[3/2]' : 'aspect-[4/5]'}"
					/>
				</div>
			{/if}
		</div>

		{#if others.length}
			<div class="mt-6 grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(var(--cols),minmax(0,1fr))] lg:gap-6 [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1" style="--cols: {others.length}">
				{#each others as photo (photo.id)}
					<img src={photo.url} alt={mediaAlt(photo, $locale, title)} loading="lazy" class="block w-full object-cover {landscape ? 'aspect-[3/2]' : 'aspect-[4/5]'}" />
				{/each}
			</div>
		{/if}
	</div>
</section>
