<script lang="ts">
	// A Talent's portrait: the profile image in colour, or, without one, the
	// initials on grey. Shared by « Talents » and the Talent's own page.
	import { t } from 'svelte-i18n';

	let {
		src = null,
		name,
		class: className = '',
	}: { src?: string | null; name: string; class?: string } = $props();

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
		class="aspect-[3/2] w-full object-cover {className}"
	/>
{:else}
	<div
		role="img"
		aria-label={$t('talents.portraitOf', { values: { name } })}
		class="@container flex aspect-[3/2] w-full items-center justify-center overflow-hidden bg-muted font-serif text-muted-foreground {className}"
	>
		<span class="text-[34cqw] leading-none tracking-[0.02em]">{initials}</span>
	</div>
{/if}
