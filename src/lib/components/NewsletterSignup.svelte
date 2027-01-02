<script lang="ts">
	import { page } from '$app/state';
	import { t, locale } from 'svelte-i18n';

	// ink: a black box; outline: a framed box on a black page; plain: the form
	// alone, in ink on a white page, for a row that carries its own title.
	let { tone = 'ink' }: { tone?: 'ink' | 'outline' | 'plain' } = $props();

	let email = $state('');
	let consent = $state(false);
	let status = $state<'idle' | 'sending' | 'success' | 'error'>('idle');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (status === 'sending') return;
		if (!consent) {
			status = 'error';
			return;
		}
		status = 'sending';
		try {
			const response = await fetch('/api/newsletter', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'X-CSRF-Token': page.data.csrfToken
				},
				body: JSON.stringify({
					email,
					locale: $locale === 'fr' ? 'fr' : 'en',
					consent: true
				})
			});
			if (!response.ok) throw new Error(String(response.status));
			status = 'success';
		} catch {
			status = 'error';
		}
	}

	const isInk = $derived(tone === 'ink');
	const isPlain = $derived(tone === 'plain');
	// Two boxes may share a page (the preview): each needs its own ids.
	const uid = $props.id();
</script>

<div
	class="w-full box-border {isPlain
		? 'text-foreground'
		: isInk
			? 'p-6 sm:p-10 bg-foreground text-white'
			: 'p-6 sm:p-10 border border-white/25 text-white'}"
>
	{#if !isPlain}
		<p class="text-xs font-medium tracking-[0.15em] uppercase">
			{$t('newsletterSignup.label')}
		</p>
		<h2 class="mt-3.5 font-serif font-normal text-[30px] sm:text-[40px] leading-[1.08]">
			{$t('newsletterSignup.title')}
		</h2>
		<p class="mt-3.5">
			{$t('newsletterSignup.body')}
		</p>
	{/if}

	<div class="relative {isPlain ? '' : 'mt-[22px]'}">
		<form
			onsubmit={submit}
			class="flex flex-wrap gap-3 {status === 'success' ? 'invisible' : ''}"
			aria-hidden={status === 'success'}
			inert={status === 'success'}
		>
			<label class="sr-only" for="{uid}-email">{$t('newsletterSignup.emailLabel')}</label>
			<input
				id="{uid}-email"
				type="email"
				name="email"
				required
				autocomplete="email"
				placeholder={$t('newsletterSignup.emailPlaceholder')}
				bind:value={email}
				disabled={status === 'sending'}
				class="flex-[1_1_200px] min-w-0 h-12 box-border px-3.5 bg-transparent text-base placeholder:opacity-60 focus:outline-2 focus:outline-offset-2 focus:outline-current {isPlain
					? 'border border-foreground/45 text-foreground'
					: 'border border-white/55 text-white'}"
			/>
			<button
				type="submit"
				disabled={status === 'sending'}
				class="h-12 px-[22px] text-base font-medium cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-50 focus:outline-2 focus:outline-offset-2 focus:outline-current {isPlain
					? 'bg-foreground text-white'
					: 'bg-white text-foreground'}"
			>
				{#if status === 'sending'}
					{$t('newsletterSignup.sending')}
				{:else}
					{$t('newsletterSignup.submit')}
				{/if}
			</button>
			<label for="{uid}-consent" class="basis-full flex items-start gap-3 cursor-pointer text-left">
				<input
					id="{uid}-consent"
					type="checkbox"
					bind:checked={consent}
					class="mt-1 accent-current focus:outline-2 focus:outline-offset-2 focus:outline-current"
				/>
				<span class="text-sm leading-relaxed opacity-70">
					{$t('newsletterSignup.consent')}
				</span>
			</label>
			<p class="basis-full min-h-[3.75rem] text-sm sm:min-h-10" role="alert">
				{#if status === 'error'}
					{$t('newsletterSignup.error')}
				{/if}
			</p>
		</form>

		{#if status === 'success'}
			<p class="absolute inset-0 flex items-center font-serif text-lg leading-snug" role="status">
				{$t('newsletterSignup.success')}
			</p>
		{/if}
	</div>
</div>
