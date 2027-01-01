<script lang="ts">
	// The « La carte » card of a Portfolio project (board J3): the Menus at the
	// left, the Drinks cards at the right, set as one printed card in a double
	// frame. No prices here: a project's page only shows the card's content.
	import { t } from 'svelte-i18n';
	import type { DrinksView, ProjectMenu } from '#lib/utils/event-page.ts';

	let {
		menus,
		drinks,
		label,
	}: { menus: ProjectMenu[]; drinks: DrinksView[]; label: string } = $props();

	const small = 'text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground';
	const dish = 'font-serif text-[22px] leading-snug text-balance';
	const both = $derived(menus.length > 0 && drinks.length > 0);
</script>

<div class="mx-auto box-border max-w-[1040px] border border-foreground p-1.5 lg:p-2.5">
	<div class="border border-foreground px-[18px] py-9 lg:px-16 lg:pt-14 lg:pb-16">
		<p class="text-center {small}">{label}</p>
		<h2 class="mt-3.5 mb-11 text-center font-serif text-[40px] leading-none lg:text-[60px]">{$t('events.project.theMenu')}</h2>
		<div class="grid grid-cols-1 gap-12 {both ? 'lg:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)]' : 'mx-auto max-w-md'}">
			{#if menus.length}
				<div class="flex flex-col gap-12 text-center">
					{#each menus as menu, m (m)}
						<section class="flex flex-col gap-8">
							<h3 class={small}>{menu.name}</h3>
							<ol class="flex flex-col gap-7">
								{#each menu.courses as course, c (c)}
									<li class="flex flex-col gap-3">
										{#if course.label}<p class={small}>{course.label}</p>{/if}
										{#each course.dishes as item, d (d)}
											{#if d > 0 && item.alternative}
												<p class="font-serif text-sm italic text-muted-foreground">{$t('events.booking.or')}</p>
											{/if}
											<div class="flex flex-col gap-1">
												<p class={dish}>{item.name}</p>
												{#if item.description}<p class="text-[15px] leading-[1.45] text-pretty text-muted-foreground">{item.description}</p>{/if}
											</div>
										{/each}
									</li>
								{/each}
							</ol>
							<!-- A Menu written as free lines keeps its lines, and reads as the menu itself when it has no Courses. -->
							{#if menu.note}
								<p class="whitespace-pre-line text-pretty {menu.courses.length ? 'text-[15px] leading-[1.45] text-muted-foreground' : 'text-[17px] leading-[1.7]'}">{menu.note}</p>
							{/if}
						</section>
					{/each}
				</div>
			{/if}
			{#if both}<span class="hidden bg-foreground/20 lg:block" aria-hidden="true"></span>{/if}
			{#if drinks.length}
				<div class="flex flex-col gap-12 text-center">
					{#each drinks as card, k (k)}
						<section class="flex flex-col gap-8">
							{#if card.name}<h3 class={small}>{card.name}</h3>{/if}
							<ol class="flex flex-col gap-7">
								{#each card.sections as section, s (s)}
									<li class="flex flex-col gap-3">
										{#if section.label}<p class={small}>{section.label}</p>{/if}
										{#each section.drinks as drink, d (d)}
											<div class="flex flex-col gap-1">
												<p class={dish}>{drink.name}</p>
												{#if drink.description}<p class="text-[15px] leading-[1.45] text-pretty text-muted-foreground">{drink.description}</p>{/if}
											</div>
										{/each}
									</li>
								{/each}
							</ol>
							{#if card.note}<p class="whitespace-pre-line text-[15px] leading-[1.45] text-pretty text-muted-foreground">{card.note}</p>{/if}
						</section>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>
