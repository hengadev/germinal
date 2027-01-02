<script lang="ts">
	// « Écrivez-nous. », the ending of the Manifesto and the home page: three
	// things we need to begin, none of them certain, then how to send them,
	// and the newsletter's box beside them.
	import { ArrowRight } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import NewsletterSignup from '#lib/components/NewsletterSignup.svelte';

	const ITEMS = ['say', 'who', 'when'] as const;
</script>

<section class="mx-auto w-full max-w-[1280px] px-5 lg:px-12 pt-24 pb-20 lg:pt-32 lg:pb-24" aria-labelledby="closing-title">
	<div class="grid gap-16 lg:grid-cols-12 lg:gap-24">
		<div class="lg:col-span-7">
			<h2 id="closing-title" class="font-serif text-5xl leading-none lg:text-[76px]">{$t('manifesto.closingLetter.title')}</h2>
			<p class="mt-6 max-w-sm text-lg leading-relaxed text-foreground-alt lg:text-xl">{$t('manifesto.closingLetter.body')}</p>
			<ul class="mt-7 border-b border-border-card">
				{#each ITEMS as item (item)}
					<li class="border-t border-border-card py-4 font-serif text-[30px] leading-tight">
						{$t(`manifesto.closingLetter.${item}`)}
					</li>
				{/each}
			</ul>
			<div class="mt-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
				<a
					href="/contact"
					class="group inline-flex items-center gap-3 self-start bg-foreground px-6 py-3.5 text-white transition-colors hover:bg-foreground-alt"
				>
					{$t('manifesto.newProjectCta')}
					<ArrowRight size={18} aria-hidden="true" class="transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
				</a>
				<p class="text-foreground-alt">
					{$t('manifesto.closingLetter.orWrite')}
					<a href="mailto:contact@germinalstudio.co" class="text-foreground underline decoration-border-input-hover underline-offset-4 hover:decoration-foreground"
						>contact@germinalstudio.co</a
					>
				</p>
			</div>
			<p class="mt-16 font-serif text-lg text-foreground-alt italic">{$t('manifesto.signature')}</p>
		</div>
		<div class="lg:col-span-5 lg:pt-3">
			<NewsletterSignup tone="ink" />
		</div>
	</div>
</section>
