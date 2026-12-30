<script lang="ts">
	import { columnsOf } from '#lib/utils/table-head.ts';
	import { PARIS, shortDate } from '#lib/utils/french-dates.ts';
	import { Search, Users, Download } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { guestKeyFromEmail } from '#lib/utils/guest-email.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import Pages from '#lib/components/admin/Pages.svelte';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';

	let { data }: { data: PageData } = $props();
	const uid = $props.id();

	const formatDate = (dateString: string) => shortDate(dateString, PARIS);

	// The search, the tag and the order are in the address, and the server answers them.
	const list = listAddress({ typed: ['search'] });
	const filtered = $derived(Boolean(data.search || data.tag));
	const showAll = () => list.clear('tag');

	function hrefWith(params: Record<string, string | number>): string {
		const search = new URLSearchParams();
		const current: Record<string, string | number> = {
			search: data.search,
			sort: data.sort,
			page: data.page,
			tag: data.tag
		};
		for (const [key, value] of Object.entries({ ...current, ...params })) {
			const str = String(value);
			if (str && str !== 'last-visit') search.set(key, str);
		}
		const query = search.toString();
		return query ? `/admin/clients?${query}` : '/admin/clients';
	}

	const selectClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';

	// A phone: the name over what is known, then what was paid. A computer: the email under the
	// name, what is known beside it, and the newsletter from 1280 px.
	const LINE =
		'relative grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 transition-colors hover:bg-muted/50 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_11rem] lg:gap-x-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_13rem_11rem]';

	const sortOptions: { value: string; label: string }[] = [
		{ value: 'last-visit', label: 'Dernière visite' },
		{ value: 'visits', label: 'Visites' },
		{ value: 'amount', label: 'Montant payé' }
	];
</script>

<svelte:head>
	<title>Clients · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-3 lg:py-8">
	<div class="mb-2 lg:mb-6">
		<h1 class="text-2xl font-semibold text-foreground">Clients</h1>
		{#if data.erased}
			<p class="mt-3 rounded-lg border border-border-card bg-muted/50 px-4 py-3 text-sm text-foreground">
				Les données du client ont été supprimées : ses réservations ont été anonymisées et sa note,
				sa newsletter et ses listes d'attente supprimées.
			</p>
		{/if}
		<p class="text-sm text-muted-foreground mt-1">
			<span class="lg:hidden">Un client, c'est un email.</span>
			<span class="hidden lg:inline">
				Un client est identifié par son email. L'identité d'un client est effacée un an après sa
				séance : l'historique ne remonte qu'à environ un an.
			</span>
		</p>
		<a
			href="/admin/export/subscribers"
			class="mt-1 lg:mt-3 inline-flex min-h-11 lg:min-h-0 items-center gap-1 text-sm text-foreground-alt hover:text-foreground"
		>
			<Download size={14} /> Exporter les abonnés à la newsletter (CSV)
		</a>
	</div>

	<ListFilters active={data.tag ? 1 : 0} results={data.total} {filtered} onreset={showAll}>
		{#snippet search(id)}
			<div class="min-w-0 flex-1">
				<label for="{id}-search" class="sr-only lg:not-sr-only lg:mb-1 lg:block text-sm font-medium text-foreground-alt">Rechercher</label>
				<div class="relative">
					<Search size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<input
						id="{id}-search"
						type="text"
						bind:value={list.typed.search}
						placeholder="Nom ou email"
						class="w-full min-h-11 rounded-full border border-border-input bg-background py-2.5 pr-4 pl-11 text-base placeholder:text-muted-foreground focus:ring-2 focus:ring-foreground focus:outline-none lg:text-sm"
					/>
				</div>
			</div>
		{/snippet}
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-tag" class="block text-sm font-medium text-foreground-alt mb-1">Filtrer par tag</label>
				<select id="{id}-tag" value={data.tag} onchange={(event) => list.choose({ tag: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les tags</option>
					{#each data.tags as tag (tag)}
						<option value={tag}>{tag}</option>
					{/each}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-sort" class="block text-sm font-medium text-foreground-alt mb-1">Trier par</label>
				<select
					id="{id}-sort"
					class={selectClass}
					value={data.sort}
					onchange={(event) => {
						const sort = event.currentTarget.value;
						list.choose({ sort: sort === 'last-visit' ? '' : sort });
					}}
				>
					{#each sortOptions as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<p>{data.total} client{data.total > 1 ? 's' : ''}</p>
		{/snippet}
	</ListFilters>

	{#if data.guests.length === 0 && filtered}
		<NoResult onreset={showAll} />
	{:else if data.guests.length === 0}
		<div class="rounded-[1.625rem] bg-muted p-12 text-center">
			<Users size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
			<h2 class="text-xl font-semibold text-foreground mb-2">Aucun client trouvé</h2>
			<p class="text-muted-foreground">Aucun client n'a encore de réservation avec email</p>
		</div>
	{:else}
		<!-- One line a client, the same at every width: who, what is known of their visits, then what
		     they paid. The whole line leads to their page. A computer adds the email and the newsletter. -->
		<div class="table-frame">
		<div class="table-head {columnsOf(LINE)}" aria-hidden="true">
			<span>Client</span>
			<span>Dernière visite</span>
			<span class="max-xl:hidden">Newsletter</span>
			<span class="text-right">Payé</span>
		</div>
		<ul>
			{#each data.guests as guest (guest.email)}
				<li class={LINE}>
					<p class="min-w-0 text-[1.0625rem] leading-snug font-medium text-foreground">
						<a
							href="/admin/clients/{guestKeyFromEmail(guest.email)}"
							class="block truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-foreground"
						>{guest.name}</a>
					</p>
					<p class="col-start-1 truncate text-[0.9rem] leading-snug text-muted-foreground max-lg:hidden" title={guest.email}>{guest.email}</p>
					<p class="col-start-1 truncate text-[0.9rem] leading-snug text-muted-foreground lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:text-[0.9375rem] lg:whitespace-normal">
						{#if guest.lastVisit}
							<span class="note whitespace-nowrap"><span class="sr-only">Dernière visite le</span> {shortDate(guest.lastVisit, guest.lastVisitTimeZone)}</span>
						{/if}
						{#if guest.upcoming > 0}<span class="note font-medium whitespace-nowrap text-foreground">{guest.upcoming} à venir</span>{/if}
						{#if guest.noShows > 0}<span class="note whitespace-nowrap">{guest.noShows} no-show{guest.noShows > 1 ? 's' : ''}</span>{/if}
						{#each guest.tags as tag (tag)}<span class="note whitespace-nowrap">{tag}</span>{/each}
					</p>
					<p class="col-start-3 row-span-2 row-start-1 text-[0.9375rem] text-muted-foreground max-xl:hidden">
						{#if guest.newsletter === null}
							<span class="sr-only">Newsletter : jamais inscrit</span>
						{:else if guest.newsletter.subscribed}
							Abonné<span class="sr-only"> à la newsletter</span>{#if guest.newsletter.since}<span class="block text-[0.9rem]">depuis le {formatDate(guest.newsletter.since)}</span>{/if}
						{:else}
							Désabonné<span class="sr-only"> de la newsletter</span>
						{/if}
					</p>
					<p class="col-start-2 row-span-2 row-start-1 text-right whitespace-nowrap lg:col-start-3 xl:col-start-4">
						<span class="block text-base leading-snug tabular-nums text-foreground">
							{#if guest.amounts.length === 0}
								<span class="sr-only">Rien payé</span>
							{:else}
								{#each guest.amounts as amount (amount.currency)}
									<span class="block">{formatCurrency(amount.amount, amount.currency, 'fr-FR')}</span>
								{/each}
							{/if}
						</span>
						<span class="block text-[0.9rem] leading-snug tabular-nums text-muted-foreground">
							{guest.visits} visite{guest.visits > 1 ? 's' : ''}<span class="max-lg:hidden">, {guest.guestsArrived} arrivé{guest.guestsArrived > 1 ? 's' : ''}</span>
						</span>
					</p>
				</li>
			{/each}
		</ul>
		</div>

		<Pages page={data.page} pageCount={data.pageCount} href={(page) => hrefWith({ page })} />
	{/if}
</div>

<style>
	/* A dot between two things known of a client. */
	.note:not(:last-child)::after {
		content: '·';
		margin-inline: 0.45em 0.2em;
		font-weight: 400;
		color: var(--muted-foreground);
	}
</style>
