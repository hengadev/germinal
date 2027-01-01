<script lang="ts">
	// The ending of a white list page (« À venir », Talents): a label, one
	// sentence and one link to go on, beside the newsletter's box.
	import NewsletterSignup from '#lib/components/NewsletterSignup.svelte';

	let {
		label,
		title,
		text = '',
		href,
		cta,
	}: { label: string; title: string; text?: string; href: string; cta: string } = $props();
</script>

<section class="mx-auto w-full max-w-[1280px] px-5 py-16 lg:px-12 lg:py-28">
	<div class="grid items-center gap-12 border-t border-foreground pt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-20 lg:pt-14">
		<div>
			<p class="font-mono text-[13px] font-medium tracking-[0.02em] text-foreground-alt">{label}</p>
			<h2 class="mt-3.5 font-serif text-[40px] leading-none lg:text-[76px]">{title}</h2>
			{#if text}
				<p class="mt-5 max-w-[26em] text-foreground-alt">{text}</p>
			{/if}
			<a {href} class="mt-7 inline-block bg-foreground px-6 py-3.5 font-medium text-white transition-colors hover:bg-foreground-alt">{cta} →</a>
		</div>
		<NewsletterSignup tone="ink" />
	</div>
</section>
