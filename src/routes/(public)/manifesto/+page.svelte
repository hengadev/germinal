<script lang="ts">
	// The manifesto as one invitation card on white, in a double frame: a
	// detail of the 1797 engraving of the month Germinal at its head, what the
	// name means, then the studio's way of working in six numbered lines (the
	// title at the left, its text at the right, the key words in ink) and how
	// to answer. Under the card, four photographs of the projects and the
	// newsletter's line.
	import { t, locale } from 'svelte-i18n';
	import NewsletterSignup from '#lib/components/NewsletterSignup.svelte';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { MANIFESTO_POINTS, apostrophes, emphasisOf, photoTitle, projectsShown } from '#lib/components/manifesto/manifesto.ts';

	let { data } = $props();

	const credits = $derived(
		projectsShown(data.photos, $locale)
			.map((project) => (project.year ? $t('manifesto.photoOf', { values: project }) : project.title))
			.join(' · ')
	);
</script>

<svelte:head>
	<title>{$t('manifesto.pageTitle')}</title>
	<meta name="description" content={$t('manifesto.metaDescription')} />
</svelte:head>

<div class="pt-[72px]">
	<section class="px-3 pt-3 pb-11 lg:px-12 lg:pt-10 lg:pb-20">
		<article class="mx-auto max-w-[920px] border border-foreground p-1.5 lg:p-2.5">
			<div class="border border-foreground text-center">
				<figure class="m-0">
					<img
						src="/manifesto/germinal-1797.jpg"
						alt={$t('manifesto.card.engravingAlt')}
						width="1400"
						height="1050"
						class="block aspect-[4/3] w-full object-cover object-[50%_17%] contrast-[1.05] lg:aspect-video"
					/>
					<figcaption class="px-3.5 pt-2.5 text-[13px] leading-[1.45] text-[#767676] italic lg:px-6 lg:text-sm">
						{$t('manifesto.card.engravingCaption')}
					</figcaption>
				</figure>

				<div class="px-5 pt-[22px] pb-10 lg:px-14 lg:pt-9 lg:pb-20">
					<p class="mx-auto max-w-[30em] text-[15px] leading-normal text-foreground-alt italic lg:text-[17px]">
						{$t('manifesto.card.definition')}
					</p>

					<p class="mt-[26px] text-xs font-medium tracking-[0.15em] text-[#767676] uppercase lg:mt-11">{$t('manifesto.card.label')}</p>
					<h1 class="mx-auto mt-3 max-w-[16em] font-serif text-[30px] leading-[1.08] font-normal text-balance lg:mt-5 lg:text-[56px]">
						{apostrophes($t('manifesto.card.title'))}
					</h1>
					<p class="mx-auto mt-[18px] max-w-[31em] leading-[1.6] lg:mt-7 lg:text-xl">{$t('manifesto.card.lead')}</p>
					<p class="mx-auto mt-7 max-w-[13em] font-serif text-[30px] leading-[1.06] text-balance italic lg:mt-11 lg:text-[56px]">
						{apostrophes($t('manifesto.card.motto'))}
					</p>

					<div class="my-7 h-px w-full bg-foreground lg:my-11"></div>

					<!-- Read down the left column for the six points, across a line for one of them. -->
					<ol class="m-0 grid list-none gap-[26px] p-0 text-left lg:gap-[38px]">
						{#each MANIFESTO_POINTS as point, i (point)}
							<li class="grid gap-1.5 lg:grid-cols-[36px_minmax(0,5fr)_minmax(0,6fr)] lg:items-baseline lg:gap-x-7 lg:gap-y-0">
								<span class="font-mono text-xs font-medium tracking-[0.02em] text-[#767676] lg:text-[13px]" aria-hidden="true"
									>{String(i + 1).padStart(2, '0')}</span
								>
								<h2 class="m-0 font-serif text-[27px] leading-[1.1] font-normal text-balance lg:text-[32px] lg:leading-[1.12]">
									{apostrophes($t(`manifesto.card.points.${point}.title`))}
								</h2>
								<p class="mt-0.5 mb-0 leading-[1.55] text-[#767676] lg:mt-0 lg:text-[17px]">
									{#each emphasisOf($t(`manifesto.card.points.${point}.body`)) as part, n (n)}{#if part.strong}<span
												class="font-medium text-foreground">{part.text}</span
											>{:else}{part.text}{/if}{/each}
								</p>
							</li>
						{/each}
					</ol>

					<div class="my-7 h-px w-full bg-foreground lg:my-11"></div>

					<p class="font-mono text-xs font-medium tracking-[0.02em] text-[#767676] lg:text-[13px]">{$t('manifesto.card.rsvp')}</p>
					<p class="mt-2.5 font-serif text-[22px] leading-[1.2] lg:mt-3.5 lg:text-[34px]">
						<a href="mailto:contact@germinalstudio.co" class="underline decoration-1 underline-offset-4 transition-opacity hover:opacity-70"
							>contact@germinalstudio.co</a
						>
					</p>
					<p class="mx-auto mt-2 max-w-[26em] text-foreground-alt lg:mt-2.5">{$t('manifesto.card.rsvpBody')}</p>
					<div>
						<a
							href="/contact"
							class="mt-5 inline-flex min-h-11 items-center bg-foreground px-6 py-3.5 font-medium text-white transition-opacity hover:opacity-80 lg:mt-7"
							>{$t('manifesto.newProjectCta')} →</a
						>
					</div>
					<p class="mt-7 font-serif text-lg text-foreground-alt italic lg:mt-10 lg:text-[22px]">{$t('manifesto.card.signature')}</p>
				</div>
			</div>
		</article>
	</section>

	{#if data.photos.length}
		<section class="mx-auto w-full max-w-[1280px] px-5 pt-3 lg:px-12 lg:pt-6" aria-label={$t('manifesto.card.photosLabel')}>
			<div class="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
				{#each data.photos as photo (photo.id)}
					<a href="/events/{photo.eventId}" class="block transition-opacity hover:opacity-80">
						<img
							src={photo.url}
							alt={mediaAlt(photo, $locale, photoTitle(photo, $locale))}
							loading="lazy"
							class="block aspect-[4/5] w-full object-cover"
						/>
					</a>
				{/each}
			</div>
			<p class="mt-3 text-sm text-[#767676] italic">{credits}</p>
		</section>
	{/if}

	<!-- « La lettre » as one line between two hairlines, as at the end of the list of projects. -->
	<section class="mx-auto w-full max-w-[1280px] px-5 pt-9 pb-14 lg:px-12 lg:pt-[72px] lg:pb-28">
		<div
			class="grid gap-2.5 border-y border-foreground py-[22px] lg:grid-cols-[96px_minmax(0,1fr)_auto] lg:items-center lg:gap-x-8 lg:py-[34px]"
		>
			<span class="font-mono text-xs font-medium tracking-[0.02em] text-[#767676] lg:text-[13px]">{$t('newsletterSignup.label')}</span>
			<div>
				<p class="m-0 font-serif text-[30px] leading-[1.05] text-[#767676] lg:text-[52px]">{$t('newsletterSignup.title')}</p>
				<p class="mt-2.5 mb-0 max-w-[30em] text-foreground-alt">{$t('newsletterSignup.body')}</p>
			</div>
			<div class="mt-1.5 lg:mt-0 lg:w-[400px]"><NewsletterSignup tone="plain" /></div>
		</div>
	</section>
</div>
