<script lang="ts">
	// The home page opens on one photograph, edge to edge, under a shade
	// deep enough for the navigation and the words to read: the next
	// Event's when there is a Spotlight, else the latest project's, under
	// the manifesto's title. Then the studio, always; the past projects as
	// panels that open; the Talents as a frieze; the disciplines as three
	// lines into the Manifesto; and the letter that closes the Manifesto.
	import { ArrowRight } from '@lucide/svelte';
	import { t, locale } from 'svelte-i18n';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import ClosingLetter from '#lib/components/ClosingLetter.svelte';
	import ProjectBand from '#lib/components/home/ProjectBand.svelte';
	import ProjectsGallery from '#lib/components/home/ProjectsGallery.svelte';
	import TalentsFrise from '#lib/components/home/TalentsFrise.svelte';
	import { datesOf, placeOf, titleOf } from '#lib/components/home/home.ts';
	import { bandDishesOf, pageLang, projectMenusOf } from '#lib/utils/event-page.ts';
	import { DISCIPLINES, POINTS } from '#lib/components/manifesto/manifesto.ts';
	import Upcoming from '#lib/components/home/Upcoming.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const spotlight = $derived(data.spotlightEvent);
	// « À venir » (issue 071): every upcoming Public Event but the one the
	// hero already shows; nothing upcoming, no section.
	const upcoming = $derived(data.upcoming.filter((e) => e.id !== spotlight?.id));
	// The Portfolio, newest first, each with a cover.
	const projects = $derived(data.events.filter((e) => e.isPortfolio && e.coverMedia && !e.isSpotlight));
	const talents = $derived(data.talents);
	// The band's dishes (issue 086): the Menus of the project, in the page's language.
	const dishesOf = (eventId: string) => {
		const menus = data.bandMenus[eventId];
		return menus ? bandDishesOf(projectMenusOf(menus.menuServices, menus.menus, pageLang($locale))) : [];
	};
	// Without a Spotlight, the hero chosen in the admin's settings, else the
	// latest project's photograph.
	const heroMedia = $derived(spotlight ? null : (data.heroVideo ?? data.heroImage));
	const cover = $derived(spotlight ?? (heroMedia ? null : projects[0]));
	// The hero title, one line per clause: « Une table, / un lieu, / un moment. »
	const heroLines = $derived($t('home.heroTitle').split(', '));

	// The hero video holds still for visitors who ask for less motion.
	let heroVideo: HTMLVideoElement | undefined = $state();
	$effect(() => {
		if (heroVideo && matchMedia('(prefers-reduced-motion: reduce)').matches) heroVideo.pause();
	});
</script>

<svelte:head>
	<title>{$t('home.metaTitle')}</title>
	<meta name="description" content={$t('home.metaDescription')} />
</svelte:head>

<!-- The photograph, and who speaks over it. -->
<section class="relative flex h-svh min-h-[36rem] flex-col justify-end overflow-hidden bg-foreground text-white">
	{#if !spotlight && data.heroVideo}
		<video bind:this={heroVideo} src={data.heroVideo.url} class="absolute inset-0 h-full w-full object-cover" autoplay muted loop playsinline></video>
	{:else if !spotlight && data.heroImage}
		<img src={data.heroImage.url} alt={mediaAlt(data.heroImage, $locale, 'Germinal')} class="absolute inset-0 h-full w-full object-cover grayscale" />
	{:else if cover?.coverMedia}
		<img
			src={cover.coverMedia.url}
			alt={mediaAlt(cover.coverMedia, $locale, titleOf(cover, $locale))}
			class="absolute inset-0 h-full w-full object-cover grayscale"
		/>
	{/if}
	<!-- Enough shade for the bar above and the words below to read. -->
	<div
		class="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.6),rgb(0_0_0/0.3)_18%,rgb(0_0_0/0.3)_40%,rgb(0_0_0/0.82))]"
		aria-hidden="true"
	></div>

	<div class="relative mx-auto grid w-full max-w-[1280px] px-5 lg:px-12 gap-8 pb-10 lg:grid-cols-12 lg:items-end lg:pb-14">
		<div class="lg:col-span-8">
			{#if spotlight}
				<h1 class="font-serif text-6xl leading-[0.98] lg:text-8xl">
					<span class="block text-3xl text-white/80 italic lg:text-5xl">{$t('home.next')}</span>
					{titleOf(spotlight, $locale)}
				</h1>
				<p class="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-lg text-white/85">
					<span class="text-white">{datesOf(spotlight, $locale)}</span>
					<span>{placeOf(spotlight, $locale)}</span>
				</p>
				<div class="mt-8 flex flex-wrap items-center gap-6">
					<a href="/spotlight" class="group inline-flex items-center gap-3 bg-white px-6 py-3.5 text-foreground transition-colors hover:bg-white/85">
						{$t('home.discover')}
						<ArrowRight size={18} aria-hidden="true" class="transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
					</a>
				</div>
			{:else}
				<p class="mb-5 text-xs font-medium tracking-[0.15em] uppercase">{$t('home.heroLabel')}</p>
				<h1 class="max-w-4xl font-serif text-6xl leading-[0.98] lg:text-[116px]">
					{#each heroLines as line, i (i)}
						<span class="block">{line}{i < heroLines.length - 1 ? ',' : ''}</span>
					{/each}
				</h1>
			{/if}
		</div>
		{#if !spotlight}
			<div class="flex flex-wrap items-center gap-7 lg:col-span-4 lg:justify-end">
				<a href="/events" class="group inline-flex items-center gap-3 bg-white px-6 py-3.5 text-foreground transition-colors hover:bg-white/85">
					{$t('home.seeProjects')}
					<ArrowRight size={18} aria-hidden="true" class="transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
				</a>
				<a href="/manifesto" class="text-white/85 underline decoration-white/40 underline-offset-4 hover:text-white hover:decoration-white">
					{$t('home.readManifesto')}
				</a>
			</div>
		{/if}
	</div>
</section>

<!-- « À venir », right under the hero (issue 071). -->
{#if upcoming.length}
	<section class="mx-auto w-full max-w-[1280px] px-5 lg:px-12 pt-24 lg:pt-32" aria-labelledby="upcoming-title">
		<div class="mb-10 flex items-baseline justify-between gap-6 lg:mb-14">
			<h2 id="upcoming-title" class="font-serif text-4xl leading-tight lg:text-6xl">
				{$t(spotlight ? 'home.alsoUpcomingTitle' : 'home.upcomingTitle')}
			</h2>
			<a href="/a-venir" class="shrink-0 text-foreground-alt underline decoration-border-input-hover underline-offset-4 hover:text-foreground hover:decoration-foreground">
				{$t('home.fullProgramme')}
			</a>
		</div>
		<Upcoming events={upcoming} />
	</section>
{/if}

<!-- The studio, always second. -->
<section class="mx-auto grid w-full max-w-[1280px] px-5 lg:px-12 gap-8 pt-24 lg:grid-cols-12 lg:gap-12 lg:pt-32" aria-labelledby="studio-title">
	<div class="flex flex-wrap items-baseline justify-between gap-3 lg:col-span-12">
		<h2 id="studio-title" class="text-xs font-medium tracking-[0.15em] uppercase">{$t('home.studioLabel')}</h2>
		<a href="/manifesto" class="text-foreground-alt underline decoration-border-input-hover underline-offset-4 hover:text-foreground hover:decoration-foreground">
			{$t('home.readManifesto')} →
		</a>
	</div>
	<p class="font-serif text-[34px] leading-[1.14] text-balance lg:col-span-12 lg:text-[66px]">
		{$t('home.studioLead')}
		<span class="text-[#767676]">{$t('home.studioMiddle')}</span>
		{$t('home.studioEnd')}
	</p>
</section>

<!-- The past projects: one or two as full-width bands (issue 084), three or more as panels that open. -->
{#if projects.length && projects.length < 3}
	{#each projects as project, i (project.id)}
		<ProjectBand {project} index={i} dishes={dishesOf(project.id)} />
	{/each}
{:else if projects.length}
	<section class="mx-auto w-full max-w-[1280px] px-5 lg:px-12 pt-24 lg:pt-32" aria-labelledby="projects-title">
		<div class="flex items-baseline justify-between gap-6">
			<h2 id="projects-title" class="font-serif text-4xl leading-tight lg:text-6xl">{$t('home.projectsTitle')}</h2>
			<a href="/events" class="shrink-0 text-foreground-alt underline decoration-border-input-hover underline-offset-4 hover:text-foreground hover:decoration-foreground">
				{$t('home.allProjects')}
			</a>
		</div>
		<div class="mt-12 lg:mt-16">
			<ProjectsGallery {projects} />
		</div>
	</section>
{/if}

<!-- The Talents. -->
{#if talents.length}
	<section class="mx-auto w-full max-w-[1280px] px-5 lg:px-12 pt-24 lg:pt-32" aria-labelledby="talents-title">
		<div class="flex items-baseline justify-between gap-6">
			<h2 id="talents-title" class="font-serif text-4xl leading-tight lg:text-6xl">{$t('home.talentsTitle')}</h2>
			<a href="/talents" class="shrink-0 text-foreground-alt underline decoration-border-input-hover underline-offset-4 hover:text-foreground hover:decoration-foreground">
				{$t('home.allTalents')}
			</a>
		</div>
		<p class="mt-4 max-w-xl text-lg text-foreground-alt">{$t('home.talentsBody')}</p>
		<div class="mt-12 lg:mt-16">
			<TalentsFrise {talents} />
		</div>
	</section>
{/if}

<!-- The disciplines, three lines into the manifesto. -->
<section class="mx-auto w-full max-w-[1280px] px-5 lg:px-12 pt-24 lg:pt-32" aria-labelledby="disciplines-title">
	<h2 id="disciplines-title" class="font-serif text-4xl leading-tight lg:text-[60px] lg:leading-[1.05]">{$t('home.disciplinesTitle')}</h2>
	<div class="mt-12 border-b border-foreground/20 lg:mt-16">
		{#each DISCIPLINES as { key } (key)}
			<div class="grid gap-6 border-t border-foreground/20 py-11 lg:grid-cols-12 lg:gap-12">
				<h3 class="font-serif text-4xl leading-tight lg:col-span-4 lg:text-5xl">{$t(`manifesto.${key}.title`)}</h3>
				<div class="lg:col-span-5">
					<p class="font-serif text-2xl leading-snug text-foreground-alt italic">{$t(`manifesto.${key}.tagline`)}</p>
					<p class="mt-3 text-foreground-alt lg:text-lg">{$t(`manifesto.${key}.body`)}</p>
				</div>
				<!-- A list that looks like one: an em dash before each point. -->
				<ul class="text-base lg:col-span-3 lg:pt-1.5">
					{#each POINTS as point (point)}
						<li class="flex gap-2.5 py-1"><span aria-hidden="true">—</span><span>{$t(`manifesto.${key}.point${point}`)}</span></li>
					{/each}
				</ul>
			</div>
		{/each}
	</div>
</section>

<ClosingLetter />

