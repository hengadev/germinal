<script module lang="ts">
	// Both the mobile and the desktop instances share this module state:
	// the stagger plays on the first load only (issue 033), not on every
	// navigation back.
	let firstLoad = true;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { CalendarDays, ChevronDown } from '@lucide/svelte';
	import { REVEAL, stagger } from '#lib/components/staff/motion.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	onMount(() => {
		firstLoad = false;
	});

	function titleOf(event: { titleFr: string | null; titleEn: string | null }): string {
		return event.titleFr || event.titleEn || 'Événement sans titre';
	}

	function formatDay(day: string): string {
		return new Intl.DateTimeFormat('fr-FR', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC',
		}).format(new Date(`${day}T12:00:00Z`));
	}

	function formatRange(startDate: Date, endDate: Date | null, timeZone: string): string {
		const fmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone });
		const start = fmt.format(startDate);
		const end = endDate ? fmt.format(endDate) : start;
		return start === end ? start : `${start} – ${end}`;
	}

	const underWay = $derived(data.assignments.filter((item) => item.when === 'now'));
	const upcoming = $derived(data.assignments.filter((item) => item.when === 'upcoming'));
	const past = $derived(data.assignments.filter((item) => item.when === 'past'));
</script>

<svelte:head>
	<title>Mes événements | Portail Staff</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="mb-8">
		<h1 class="text-2xl lg:text-3xl font-bold text-foreground">Mes événements</h1>
		<p class="text-sm text-muted-foreground mt-1">
			Les événements auxquels vous êtes affecté·e.
		</p>
	</div>

	{#snippet events(items: PageData['assignments'], standsOut: boolean)}
		<div
			class="bg-background border rounded-lg divide-y divide-border-card {standsOut
				? 'border-foreground'
				: 'border-border-card'}"
		>
			{#each items as item, i (item.event.id)}
				<a
					href="/staff/events/{item.event.id}"
					class="block p-6 hover:bg-muted/50 transition-colors {firstLoad ? REVEAL : ''}"
					style:animation-delay={firstLoad ? `${stagger(i)}ms` : undefined}
				>
					<div class="flex items-start justify-between gap-4">
						<div class="flex-1 min-w-0">
							<h3 class="text-base font-semibold text-foreground break-words">
								{titleOf(item.event)}
							</h3>
							{#if item.event.visibility === 'draft'}
								<span class="mt-1 inline-block rounded border border-border-input px-2 py-0.5 text-xs font-medium text-foreground-alt">
									Brouillon
								</span>
							{/if}
							{#if item.staffRoleName}
								<p class="text-sm text-muted-foreground mt-1">
									<span class="font-medium">Rôle :</span> {item.staffRoleName}
								</p>
							{/if}
							{#if item.days.length > 0}
								<p class="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
									<CalendarDays size={14} class="shrink-0" />
									<span class="capitalize">{formatDay(item.days[0])}</span>
									{#if item.days.length > 1}
										→ {formatDay(item.days[item.days.length - 1])} ({item.days.length} jours)
									{/if}
								</p>
							{:else if item.event.startDate}
								<p class="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
									<CalendarDays size={14} class="shrink-0" />
									{formatRange(item.event.startDate, item.event.endDate, item.event.timeZone)}
								</p>
							{/if}
						</div>
					</div>
				</a>
			{/each}
		</div>
	{/snippet}

	{#if data.assignments.length === 0}
		<div class="bg-background border border-border-card rounded-lg p-8 text-center">
			<p class="text-muted-foreground">
				<!-- An Admin is assigned to nothing: the email is not for them. -->
				{data.user.role === 'admin'
					? 'Aucun événement pour le moment.'
					: 'Vous recevrez un email dès que vous serez affecté·e à un événement.'}
			</p>
		</div>
	{:else}
		<div class="space-y-8">
			{#if underWay.length > 0}
				<section>
					<h2 class="text-lg font-semibold text-foreground mb-3">En ce moment</h2>
					{@render events(underWay, true)}
				</section>
			{/if}
			{#if upcoming.length > 0}
				<section>
					<h2 class="text-lg font-semibold text-foreground mb-3">À venir</h2>
					{@render events(upcoming, false)}
				</section>
			{/if}
			{#if past.length > 0}
				<details class="group">
					<summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
						<h2 class="text-lg font-semibold text-foreground">Passés</h2>
						<ChevronDown class="size-5 text-foreground-alt transition-transform group-open:rotate-180" aria-hidden="true" />
					</summary>
					<div class="mt-3">
						{@render events(past, false)}
					</div>
				</details>
			{/if}
		</div>
	{/if}
</div>
