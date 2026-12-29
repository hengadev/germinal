<script lang="ts">
	import { tick } from 'svelte';
	import { snapshot } from '$app/navigation';
	import { ScrollText } from '@lucide/svelte';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import { JOURNAL_TYPES, type JournalEntry, type Part } from '#lib/utils/journal.ts';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const list = listAddress();
	const showAll = () => list.clear('par', 'type');

	// The lines of the page, then those that « Afficher plus » added. Another choice starts again.
	let lines = $derived<JournalEntry[]>(data.entries);
	let next = $derived<string | null>(data.next);
	const chosen = $derived(`${data.par}|${data.type}`);
	const added = $derived(lines.length > data.entries.length);

	const more = sending({ says: 'button' });
	let end = $state<HTMLElement>();

	function showMore() {
		if (!next) return;
		const asked = chosen;
		const query = new URLSearchParams({ par: data.par, type: data.type, apres: next });
		return more.request<{ entries: JournalEntry[]; next: string | null }>(
			`/api/admin/audit-log?${query}`,
			{},
			async (answer) => {
				// The filters may have changed while the answer was on its way.
				if (asked !== chosen) return;
				lines = [...lines, ...answer.entries];
				next = answer.next;
				if (next) return;
				// The button is gone: the keyboard stays where it was.
				await tick();
				end?.focus({ preventScroll: true });
			}
		);
	}

	// A Back gives back the lines that were added, then the place among them: the page's own
	// scrolling is given before those lines are there.
	snapshot({
		id: 'admin-journal-lines',
		capture: () =>
			added
				? {
						chosen,
						lines: $state.snapshot(lines),
						next,
						main: document.getElementById('contenu')?.scrollTop ?? 0,
						window: window.scrollY
					}
				: null,
		restore: async (kept) => {
			if (!kept || kept.chosen !== chosen) return;
			lines = kept.lines;
			next = kept.next;
			await tick();
			const main = document.getElementById('contenu');
			if (main) main.scrollTop = kept.main;
			window.scrollTo(0, kept.window);
		}
	});

	const fieldClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
</script>

<svelte:head>
	<title>Journal d'Audit | Tableau de bord Admin</title>
</svelte:head>

<!-- On a phone a link of a sentence is tapped: its padding makes it 44 px high and moves no line. -->
{#snippet sentence(parts: Part[])}
	{#each parts as part, index (index)}{#if part.href}<a
				href={part.href}
				class="py-3 font-medium text-foreground underline underline-offset-4 hover:opacity-80 lg:py-0">{part.text}</a
			>{:else}{part.text}{/if}{/each}
{/snippet}

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="mb-8">
		<h1 class="text-3xl lg:text-4xl font-bold mb-2">Journal d'Audit</h1>
		<p class="text-muted-foreground">
			Historique chronologique des actions administratives sensibles (annulations, remboursements, suppressions, modifications de paramètres)
		</p>
	</div>

	<ListFilters
		active={[data.par, data.type].filter(Boolean).length}
		results={data.total}
		filtered={data.filtered}
		onreset={showAll}
	>
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1 lg:max-w-xs">
				<label for="{id}-par" class="block text-sm font-medium text-foreground-alt mb-1">Par</label>
				<select
					id="{id}-par"
					value={data.par}
					onchange={(event) => list.choose({ par: event.currentTarget.value })}
					class={fieldClass}
				>
					<option value="">Tout le monde</option>
					{#each data.people as person (person.value)}
						<option value={person.value}>{person.label}</option>
					{/each}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1 lg:max-w-xs">
				<label for="{id}-type" class="block text-sm font-medium text-foreground-alt mb-1">Type</label>
				<select
					id="{id}-type"
					value={data.type}
					onchange={(event) => list.choose({ type: event.currentTarget.value })}
					class={fieldClass}
				>
					<option value="">Tous les types</option>
					{#each JOURNAL_TYPES as type (type.value)}
						<option value={type.value}>{type.label}</option>
					{/each}
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<p>{data.total} ligne{data.total > 1 ? 's' : ''}</p>
		{/snippet}
	</ListFilters>

	{#if lines.length === 0 && data.filtered}
		<NoResult onreset={showAll} />
	{:else if lines.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-12 text-center">
			<ScrollText size={48} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">
				Aucune entrée d'audit
			</h2>
			<p class="text-muted-foreground">
				Les actions sensibles effectuées par les administrateurs apparaîtront ici.
			</p>
		</div>
	{:else}
		<!-- Table view for desktop -->
		<SlidingBox label="Journal" class="bg-background rounded-lg border border-border-card hidden lg:block">
			<table class="w-full">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Action
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Par
						</th>
						<th class="px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">
							Date
						</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each lines as entry (entry.id)}
						<tr class="hover:bg-muted transition-colors">
							<td class="px-6 py-4 text-sm text-foreground break-words">{@render sentence(entry.sentence)}</td>
							<td class="px-6 py-4 text-sm text-foreground">{entry.by}</td>
							<td class="px-6 py-4 text-sm text-foreground-alt whitespace-nowrap">{dateTime(entry.at, PARIS)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</SlidingBox>

		<!-- Card view for mobile -->
		<ul class="lg:hidden space-y-4">
			{#each lines as entry (entry.id)}
				<li class="bg-background rounded-lg border border-border-card p-4">
					<p class="text-sm leading-6 text-foreground break-words">{@render sentence(entry.sentence)}</p>
					<p class="mt-3 text-xs text-foreground-alt">Par {entry.by} · {dateTime(entry.at, PARIS)}</p>
				</li>
			{/each}
		</ul>

		<!-- The new lines come above this: the browser must not hold it in view and scroll to it. -->
		<div class="mt-4 text-center [overflow-anchor:none]">
			{#if next}
				<SendButton
					type="button"
					busy={more.busy}
					doing="Chargement…"
					onclick={showMore}
					class="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-input bg-background px-4 text-sm font-medium text-foreground hover:bg-muted"
				>
					Afficher plus
				</SendButton>
				<SendProblem problem={more.problem} place="mt-2 min-h-10" />
			{:else if added}
				<p bind:this={end} tabindex="-1" class="text-sm text-foreground-alt">Tout est affiché.</p>
			{/if}
		</div>
	{/if}
</div>
