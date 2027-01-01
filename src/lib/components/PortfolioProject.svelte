<script lang="ts">
	// A Portfolio Event's page (issue 045, ADR 0007), set on board J3: white,
	// everything centred. The title, the facts, the photographs, the Recap,
	// the card « La carte », the rest of the photographs, the card to write
	// and, under it, the next project. No announcement text, Seatings, prices
	// or booking: those belonged to the Event before it happened.
	import { t, locale } from 'svelte-i18n';
	import { page } from '$app/state';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { localizedText } from '#lib/utils/event-text.ts';
	import { projectPage, projectParts, type PageMedium, type ProjectPart } from '#lib/utils/event-page.ts';
	import { dealProjectPhotos, projectStream } from '#lib/utils/event-photos.ts';
	import { datesOf } from '#lib/components/home/home.ts';
	import type { EventWithMedia } from '#lib/types/events.ts';
	import PhotoViewer from './PhotoViewer.svelte';
	import { naturalSize } from '#lib/actions/natural-size.ts';
	import ProjectCard from './event-page/ProjectCard.svelte';

	let {
		project,
		/** The Admin preview of a Portfolio-only Draft (issue 081): the
		 * same quiet marker the announcement preview shows. */
		preview = false,
	}: {
		project: {
			cover: PageMedium | null;
			eventPhotos: PageMedium[];
			days: string[];
			/** The project listed after this one on « Projets », if any. */
			next?: {
				id: string;
				titleEn: string | null;
				titleFr: string | null;
				cover: PageMedium | null;
				startDate: Date | string | null;
				endDate: Date | string | null;
				timeZone: string | null;
			} | null;
			[key: string]: unknown;
		};
		preview?: boolean;
	} = $props();

	const view = $derived(projectPage(project, $locale));
	// The cover leads, then the videos, then the other photos (issue 084).
	const photos = $derived(projectStream(project.cover, project.eventPhotos));
	const nextTitle = $derived(project.next ? localizedText(project.next.titleEn, project.next.titleFr, $locale) : '');
	const nextDates = $derived(project.next ? datesOf(project.next as unknown as EventWithMedia, $locale) : '');
	const datesLabel = $derived(project.days?.length > 1 ? 'events.project.dates' : 'events.project.date');
	const venueName = $derived(view.venueLines[0] ?? '');

	const ogTitle = $derived(view.title ? `${view.title} | Germinal` : 'Germinal');
	const ogDescription = $derived((view.recap[0] ?? '').slice(0, 200));
	const ogImage = $derived(project.cover?.type === 'image' ? project.cover.url : undefined);

	/** Whether the cover is wider than tall: read once it loads, portrait until then. */
	let landscape = $state(false);
	/** The full-screen viewer's photograph, if open. */
	let open: number | null = $state(null);

	// The photographs are dealt between the parts: a row before the Recap, a row
	// after the card « La carte », and the closing part « Photographies ».
	const hasCard = $derived(view.menus.length > 0 || view.drinks.length > 0);
	const hasStory = $derived(view.recap.length > 0);
	const dealt = $derived(dealProjectPhotos(photos.length, { landscape }));
	const firstPhotos = $derived(dealt.first.map((rank) => photos[rank]));
	const secondPhotos = $derived(dealt.second.map((rank) => photos[rank]));
	const closingPhotos = $derived(dealt.closing.map((rank) => photos[rank]));
	const parts = $derived(projectParts({ recap: hasStory, card: hasCard, gallery: dealt.gallery.length > 0 }));
	const ratio = $derived(landscape ? 'aspect-[3/2]' : 'aspect-[4/5]');
	const label = 'text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground';

	/** Width over height of each photograph once loaded; 4/5 until then. */
	let ratios: Record<string, number> = $state({});
	/** Photographs per row of the gallery: five, three, or two on a phone. */
	let perRow = $state(5);
	/** The part in view on « Sur cette page ». */
	let activePart = $state('recit');

	const partId: Record<ProjectPart, string> = { story: 'recit', menu: 'carte', photographs: 'photographies' };
	const galleryRows = $derived.by(() => {
		const rows: number[][] = [];
		for (let i = 0; i < dealt.gallery.length; i += perRow) rows.push(dealt.gallery.slice(i, i + perRow));
		return rows;
	});

	function partLabel(part: ProjectPart): string {
		if (part === 'story') return $t('events.project.story');
		return part === 'menu' ? $t('events.project.theMenu') : $t('events.project.photographs');
	}

	function ratioOf(id: string): number {
		return ratios[id] ?? 0.8;
	}

	$effect(() => {
		const sync = () => {
			const w = window.innerWidth;
			perRow = w >= 1024 ? 5 : w >= 640 ? 3 : 2;
		};
		sync();
		window.addEventListener('resize', sync);
		return () => window.removeEventListener('resize', sync);
	});

	$effect(() => {
		if (parts.length !== 3) return;
		const sections = parts
			.map((p) => document.getElementById(partId[p]))
			.filter((el): el is HTMLElement => el !== null);
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) if (entry.isIntersecting) activePart = entry.target.id;
			},
			{ rootMargin: '-130px 0px -60% 0px' }
		);
		sections.forEach((el) => observer.observe(el));
		return () => observer.disconnect();
	});
</script>

<svelte:head>
	<title>{ogTitle}</title>
	<meta name="description" content={ogDescription.slice(0, 160)} />
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content="Germinal" />
	<meta property="og:title" content={ogTitle} />
	<meta property="og:description" content={ogDescription} />
	<meta property="og:url" content={page.url.href} />
	{#if ogImage}
		<meta property="og:image" content={ogImage} />
		<meta property="og:image:alt" content={mediaAlt(project.cover, $locale, view.title)} />
	{/if}
	<meta name="twitter:card" content={ogImage ? 'summary_large_image' : 'summary'} />
	<meta name="twitter:title" content={ogTitle} />
	<meta name="twitter:description" content={ogDescription} />
	{#if ogImage}
		<meta name="twitter:image" content={ogImage} />
	{/if}
</svelte:head>

{#snippet thumb(photo: PageMedium, i: number, loadHandler: boolean)}
	<button
		type="button"
		onclick={() => (open = i)}
		aria-label={$t('events.page.viewer.open', { values: { index: i + 1 } })}
		class="relative block w-full cursor-zoom-in overflow-hidden {ratio}"
		use:naturalSize={(width, height) => {
			if (loadHandler) landscape = width > height;
		}}
	>
		{#if photo.type === 'video'}
			<!-- A project video (issue 084): still on its first frame, never autoplaying; a discreet mark says it plays once chosen. -->
			<video
				src={`${photo.url}#t=0.1`}
				preload="metadata"
				muted
				playsinline
				class="block h-full w-full object-cover"
				aria-label={mediaAlt(photo, $locale, view.title)}
			></video>
			<span class="absolute bottom-3 left-3 flex size-8 items-center justify-center bg-background/80 text-xs text-foreground" aria-hidden="true">▶</span>
		{:else}
			<img
				src={photo.url}
				alt={mediaAlt(photo, $locale, view.title)}
				loading={i < 2 ? 'eager' : 'lazy'}
				decoding="async"
				class="block h-full w-full object-cover"
			/>
		{/if}
	</button>
{/snippet}

<!-- Under the fixed top bar. -->
<div class="bg-background pt-[72px] text-foreground">
	<header class="mx-auto max-w-[1280px] px-6 pt-12 text-center lg:px-12">
		<a href="/events" class="{label} mb-6 inline-block hover:text-foreground">← {$t('events.project.backToProjects')}</a>
		{#if preview}<p class="{label} mb-4">{$t('events.page.previewDraft')}</p>{/if}
		<h1 class="mx-auto max-w-[9em] font-serif text-[3.25rem] leading-[0.95] text-balance lg:text-[7.5rem]">{view.title}</h1>
	</header>

	<section class="mx-auto max-w-[1280px] px-6 pt-11 pb-11 lg:px-12" aria-label={$t('events.project.credits')}>
		<dl class="grid grid-cols-2 gap-x-5 gap-y-6 text-center lg:flex lg:flex-wrap lg:justify-center lg:gap-9 lg:[&>div]:max-w-[18rem] lg:[&>div]:min-w-[10rem] lg:[&>div]:flex-1">
			{#if view.dates}
				<div>
					<dt class={label}>{$t(datesLabel)}</dt>
					<dd class="mt-2 text-[17px] leading-snug">{view.dates}</dd>
				</div>
			{/if}
			{#if view.venueLines.length}
				<div>
					<dt class={label}>{$t('events.project.place')}</dt>
					<dd class="mt-2 text-[17px] leading-snug">{view.venueLines.join(', ')}</dd>
				</div>
			{/if}
			{#each view.credits as credit, i (i)}
				<div>
					<dt class={label}>{credit.role}</dt>
					<dd class="mt-2 text-[17px] leading-snug">
						{#if credit.href}
							<a href={credit.href} class="underline decoration-border-input-hover underline-offset-4 hover:decoration-foreground">{credit.name}</a>
						{:else}{credit.name}{/if}
					</dd>
				</div>
			{/each}
			{#if view.curator}
				<div>
					<dt class={label}>{$t('events.project.curator')}</dt>
					<dd class="mt-2 text-[17px] leading-snug">{view.curator}</dd>
				</div>
			{/if}
		</dl>
	</section>

	{#if parts.length === 3}
		<nav aria-label={$t('events.project.onThisPage')} class="sticky top-[72px] z-40 bg-background">
			<div class="mx-auto max-w-[1280px] px-5 lg:px-12">
				<ol class="flex items-center justify-start gap-5 overflow-x-auto border-t border-foreground py-3.5 [scrollbar-width:none] lg:justify-center lg:gap-11">
					{#each parts as part, i (part)}
						{@const current = activePart === partId[part]}
						<li class="shrink-0">
							<a
								href="#{partId[part]}"
								aria-current={current ? 'true' : undefined}
								class="flex items-baseline gap-2 whitespace-nowrap text-[15px] {current ? 'font-medium text-foreground' : 'text-muted-foreground'} hover:text-foreground"
							>
								<span class="font-mono text-xs">0{i + 1}</span>
								<span>{partLabel(part)}</span>
							</a>
						</li>
					{/each}
				</ol>
				<div class="border-b border-foreground/20" aria-hidden="true"></div>
			</div>
		</nav>
	{:else}
		<div class="mx-auto max-w-[1280px] px-5 lg:px-12" aria-hidden="true"><div class="h-px bg-foreground"></div></div>
	{/if}

	<section class="mx-auto max-w-[1280px] px-5 pt-8 lg:px-12">
		<div class="grid grid-cols-2 gap-2 {landscape ? 'lg:grid-cols-3' : 'lg:grid-cols-5'} [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
			{#each firstPhotos as photo, i (photo.id)}
				{@render thumb(photo, i, i === 0)}
			{/each}
		</div>
	</section>

	{#if view.recap.length}
		<section id="recit" class="scroll-mt-[128px] mx-auto mt-14 max-w-[1280px] px-5 text-center lg:mt-24 lg:px-12">
			<p class="mx-auto max-w-[21em] font-serif text-[1.5625rem] leading-[1.22] text-balance lg:text-[2.375rem]">{view.recap[0]}</p>
			<span class="mx-auto my-9 block h-px w-10 bg-foreground" aria-hidden="true"></span>
			{#each view.recap.slice(1) as paragraph, i (i)}
				<p class="mx-auto mt-5 max-w-[33em] text-[17px] leading-[1.6] text-pretty lg:text-[21px]">{paragraph}</p>
			{/each}
		</section>
	{/if}

	{#if view.menus.length || view.drinks.length}
		<section id="carte" class="scroll-mt-[128px] px-3 pt-14 lg:px-12 lg:pt-24">
			<ProjectCard
				menus={view.menus}
				drinks={view.drinks}
				label={venueName ? `Germinal — ${venueName}` : 'Germinal'}
			/>
		</section>
	{/if}

	{#if secondPhotos.length}
		<section class="mx-auto mt-14 max-w-[1280px] px-5 lg:mt-24 lg:px-12">
			<!-- A row that is not full spreads over the width rather than leaving a hole. -->
			<div class="grid grid-cols-2 gap-2 lg:grid-cols-[repeat(var(--cols),minmax(0,1fr))] [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1" style="--cols: {secondPhotos.length}">
				{#each secondPhotos as photo, i (photo.id)}
					{@render thumb(photo, dealt.second[i], false)}
				{/each}
			</div>
		</section>
	{/if}

	<!-- What is left: one more row when it fits in one, else the part below. -->
	{#if closingPhotos.length}
		<section class="mx-auto mt-2 max-w-[1280px] px-5 lg:px-12">
			<!-- A row that is not full spreads over the width rather than leaving a hole. -->
			<div class="grid grid-cols-2 gap-2 lg:grid-cols-[repeat(var(--cols),minmax(0,1fr))] [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1" style="--cols: {closingPhotos.length}">
				{#each closingPhotos as photo, i (photo.id)}
					{@render thumb(photo, dealt.closing[i], false)}
				{/each}
			</div>
		</section>
	{/if}

	{#if dealt.gallery.length}
		<section id="photographies" class="scroll-mt-[128px] mx-auto mt-14 max-w-[1280px] px-5 text-center lg:mt-24 lg:px-12">
			<h2 class="font-serif text-[2.75rem] leading-none lg:text-[60px]">{$t('events.project.photographs')}</h2>
			<p class="mt-4 font-mono text-sm text-muted-foreground">{$t('events.project.photographsHint', { values: { n: photos.length } })}</p>
			<div class="mt-9 flex flex-col gap-2">
				{#each galleryRows as row, r (r)}
					<div class="flex items-start gap-2">
						{#each row as rank (photos[rank].id)}
							{@const photo = photos[rank]}
							{@const r2 = ratioOf(photo.id)}
							<button
								type="button"
								onclick={() => (open = rank)}
								aria-label={$t('events.page.viewer.open', { values: { index: rank + 1 } })}
								class="relative block min-w-0 cursor-zoom-in overflow-hidden"
								use:naturalSize={(width, height) => (ratios[photo.id] = width / height)}
								style="flex: {r2} 1 0%; aspect-ratio: {r2}"
							>
								{#if photo.type === 'video'}
									<video
										src={`${photo.url}#t=0.1`}
										preload="metadata"
										muted
										playsinline
										class="block h-full w-full object-cover"
										aria-label={mediaAlt(photo, $locale, view.title)}
									></video>
									<span class="absolute bottom-3 left-3 flex size-8 items-center justify-center bg-background/80 text-xs text-foreground" aria-hidden="true">▶</span>
								{:else}
									<img
										src={photo.url}
										alt={mediaAlt(photo, $locale, view.title)}
										loading="lazy"
										decoding="async"
										class="block h-full w-full object-cover"
									/>
								{/if}
							</button>
						{/each}
						{#if row.length < perRow}
							<div aria-hidden="true" style="flex: {(perRow - row.length) * 0.8} 1 0%"></div>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}

	<section class="px-3 pt-14 lg:px-12 lg:pt-30" aria-label={$t('manifesto.closingLetter.title')}>
		<div class="mx-auto box-border max-w-[1040px] border border-foreground p-1.5 lg:p-2.5">
			<div class="border border-foreground px-[18px] pt-[34px] pb-10 text-center lg:px-16 lg:pt-16 lg:pb-[72px]">
				<p class={label}>{$t('events.project.yours')}</p>
				<h2 class="mx-auto mt-4 max-w-[12em] font-serif text-[34px] leading-[1.02] text-balance lg:text-[64px]">{$t('events.project.yoursText')}</h2>
				<p class="mx-auto mt-4 max-w-[26em] text-muted-foreground">{$t('events.project.yoursHint')}</p>
				<a href="/contact" class="mt-7 inline-flex min-h-11 items-center bg-foreground px-6 py-3.5 font-medium text-white transition-opacity hover:opacity-85">{$t('manifesto.newProjectCta')} →</a>
			</div>
		</div>
	</section>
</div>

{#if project.next}
	<a href="/events/{project.next.id}" aria-label="{$t('events.page.nextProject')} : {nextTitle}" class="group relative mt-14 block overflow-hidden bg-foreground text-white lg:mt-30">
		{#if project.next.cover?.type === 'image'}
			<img src={project.next.cover.url} alt="" class="absolute inset-0 h-full w-full object-cover opacity-[.42]" />
		{/if}
		<span class="relative block px-5 pt-16 pb-[68px] text-center lg:px-12 lg:pt-32 lg:pb-[136px]">
			<span class="block text-xs font-medium uppercase tracking-[0.15em] text-white/65">{$t('events.page.nextProject')}</span>
			<span class="mt-4 block font-serif text-[42px] leading-[0.98] text-balance lg:text-[104px]">{nextTitle}</span>
			<span class="mt-4 block text-white/65">{nextDates}</span>
			<span class="mt-8 inline-block border border-white px-6 py-3.5 font-medium group-hover:underline">{$t('events.project.seeProject')} →</span>
		</span>
	</a>
{/if}

<PhotoViewer {photos} bind:index={open} title={view.title} />
