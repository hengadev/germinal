<script lang="ts">
	// The manifesto as one invitation card on black: a detail of the 1797
	// engraving of the month Germinal at its head, what the name means, then
	// the studio's way of working in six points and how to answer. Under the
	// card, four photographs of the projects and the newsletter's box.
	import { t, locale } from 'svelte-i18n';
	import NewsletterSignup from '#lib/components/NewsletterSignup.svelte';
	import { mediaAlt } from '#lib/utils/media-alt.ts';
	import { MANIFESTO_POINTS, apostrophes, photoTitle, projectsShown } from '#lib/components/manifesto/manifesto.ts';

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

<div class="bg-foreground pt-[72px] text-white">
	<section class="px-3 pt-3 pb-11 lg:px-12 lg:pt-10 lg:pb-20">
		<article class="mx-auto max-w-[920px] bg-white p-[7px] text-foreground lg:p-3.5">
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

				<div class="px-5 pt-[22px] pb-10 lg:px-[88px] lg:pt-9 lg:pb-20">
					<p class="mx-auto max-w-[30em] text-[15px] leading-normal text-foreground-alt italic lg:text-[17px]">
						{$t('manifesto.card.definition')}
					</p>

					<p class="mt-[26px] text-xs font-medium tracking-[0.15em] text-[#767676] uppercase lg:mt-11">{$t('manifesto.card.label')}</p>
					<h1 class="mx-auto mt-3 max-w-[13em] font-serif text-[31px] leading-[1.08] font-normal lg:mt-5 lg:text-[56px]">
						{apostrophes($t('manifesto.card.title'))}
					</h1>
					<p class="mx-auto mt-[18px] max-w-[31em] leading-[1.6] lg:mt-7 lg:text-xl">{$t('manifesto.card.lead')}</p>
					<p class="mx-auto mt-7 max-w-[11em] font-serif text-4xl leading-[1.04] italic lg:mt-11 lg:text-[64px]">
						{apostrophes($t('manifesto.card.motto'))}
					</p>

					<div class="my-7 h-px w-full bg-foreground lg:my-11"></div>

					{#each MANIFESTO_POINTS as point, i (point)}
						{#if i > 0}
							<!-- A seed under the ground line, its shoot above: the name, drawn. -->
							<div class="my-6 lg:my-[34px]">
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 120 92"
									aria-hidden="true"
									class="mx-auto block h-[30px] w-auto"
									fill="none"
									stroke="currentColor"
									stroke-width="1.6"
								>
									<line x1="4" y1="58" x2="116" y2="58" />
									<path d="M60 73 V36 C60 18 71 9 86 9" />
									<circle cx="60" cy="80" r="7" fill="currentColor" stroke="none" />
								</svg>
							</div>
						{/if}
						<h2 class="mx-auto max-w-[14em] font-serif text-[27px] leading-[1.1] font-normal lg:text-[38px]">
							{apostrophes($t(`manifesto.card.points.${point}.title`))}
						</h2>
						<p class="mx-auto mt-2.5 max-w-[29em] leading-[1.55] text-foreground-alt lg:mt-3.5 lg:text-lg">
							{$t(`manifesto.card.points.${point}.body`)}
						</p>
					{/each}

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
			<p class="mt-3 text-sm text-[#a3a3a3] italic">{credits}</p>
		</section>
	{/if}

	<section class="px-3 py-12 lg:px-12 lg:py-24">
		<div class="mx-auto max-w-[920px]">
			<NewsletterSignup tone="outline" />
		</div>
	</section>
</div>
