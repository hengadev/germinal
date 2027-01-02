<script lang="ts">
	// A Talent's portrait: the profile image in colour, or, without one, the
	// initials on grey. Shared by « Talents » and the Talent's own page. The
	// caller gives the shape (`aspect-[3/2]`, `h-full`…); `tone="deep"` is the
	// darker grey that white text reads on (a hero, a band).
	import { t } from 'svelte-i18n';

	let {
		src = null,
		name,
		tone = 'light',
		class: className = 'aspect-[3/2]',
	}: { src?: string | null; name: string; tone?: 'light' | 'deep'; class?: string } = $props();

	const initials = $derived.by(() => {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		const first = parts[0] ? Array.from(parts[0])[0] : '';
		const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : '';
		return `${first}${last}`.toLocaleUpperCase();
	});
</script>

{#if src}
	<img
		{src}
		alt={$t('talents.portraitOf', { values: { name } })}
		loading="lazy"
		class="w-full object-cover object-[50%_25%] {className}"
	/>
{:else}
	<div
		role="img"
		aria-label={$t('talents.portraitOf', { values: { name } })}
		class="@container flex w-full items-center justify-center overflow-hidden font-serif {tone === 'deep' ? 'bg-[#9a9a9a] text-white/40' : 'bg-neutral-200 text-muted-foreground'} {className}"
	>
		<span class="text-[34cqw] leading-none tracking-[0.02em]">{initials}</span>
	</div>
{/if}
