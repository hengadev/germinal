<script lang="ts">
	import type { PageData } from "./$types";
	import Logo from "#lib/components/Logo.svelte";

	let { data }: { data: PageData } = $props();

	function formatEuro(cents: number): string {
		return new Intl.NumberFormat("fr-FR", {
			style: "currency",
			currency: "EUR",
		}).format(cents / 100);
	}

	function formatDate(date: Date): string {
		return new Date(date).toLocaleDateString("fr-FR", {
			day: "numeric",
			month: "long",
			year: "numeric",
			// The day the card stops paying is Paris's, wherever it is read from.
			timeZone: "Europe/Paris",
		});
	}
</script>

<svelte:head>
	<title>Carte cadeau Germinal</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<style>
	/* Print: only the card is printed, never the site chrome or banners. */
	@media print {
		:global(body *) {
			visibility: hidden !important;
		}
		.print-card,
		.print-card :global(*) {
			visibility: visible !important;
		}
		.print-card {
			position: absolute;
			inset: 0 auto auto 0;
			width: 100%;
			border: 1px solid #000 !important;
		}
	}
</style>

<div class="container mx-auto px-4 py-24 max-w-2xl">
	{#if data.card}
		<div class="print-card border border-border p-8 md:p-12 grid gap-6 font-serif">
			<Logo class="block h-5 w-auto" />
			<h1 class="text-2xl md:text-3xl">Carte cadeau</h1>
			{#if data.card.recipientName}
				<p>Pour {data.card.recipientName}</p>
			{/if}
			<p class="text-4xl md:text-5xl py-4">{formatEuro(data.card.amount)}</p>
			<p class="text-lg tracking-widest">{data.card.code}</p>
			<p class="text-sm text-muted-foreground">
				Valable jusqu'au {formatDate(data.card.expiresAt)}.
			</p>
			{#if data.card.message}
				<p class="whitespace-pre-wrap border-t border-border pt-4 text-sm">
					{data.card.message}
				</p>
			{/if}
			<p class="text-xs text-muted-foreground border-t border-border pt-4">
				Présentez ce code lors de vos réservations pour l'utiliser.
				germinalstudio.co
			</p>
		</div>
	{:else}
		<div class="border border-border p-8 grid gap-4">
			<h1 class="text-xl font-serif">Carte cadeau Germinal</h1>
			<p class="text-sm text-muted-foreground">
				Cette carte n'est plus disponible.
			</p>
		</div>
	{/if}
</div>
