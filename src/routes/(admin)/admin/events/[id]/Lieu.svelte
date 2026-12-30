<script lang="ts">
	// « Lieu » tab (issue 036): locations, the detailed address and the
	// Time Zone of the venue (ADR 0006). Saved with `updateEvent`, which only
	// touches the fields posted here.
	import { enhance } from '$app/forms';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { tabSaving, type EditorEvent } from './editor-forms';
	import { keepEdits } from '#lib/utils/editor-refresh.ts';
	import { MapPin } from '@lucide/svelte';
	import TimeZoneField from '#lib/components/admin/TimeZoneField.svelte';
	import EnglishVersion from '#lib/components/admin/EnglishVersion.svelte';
	import type { LieuValues } from '#lib/utils/event-warnings-live.ts';

	let {
		event,
		zones,
		locked = false,
		timeZone = $bindable(),
		past = false,
	}: {
		event: EditorEvent;
		zones: string[];
		locked?: boolean;
		/** The Time Zone picked. */
		timeZone: string;
		/** A past Event: the venue and its city first, the rest folded. */
		past?: boolean;
	} = $props();

	const toast = getToastContext();

	// The English may have been generated from the French on save: it is
	// taken back, unless edited since the save started (issue 018).
	const english = () => ({ locationEn, venueNameEn, streetAddressEn, districtEn, cityEn, countryEn });
	let sent: ReturnType<typeof english>;
	const save = tabSaving(toast, 'Modifications enregistrées', {
		before: () => {
			sent = english();
		},
		refresh: () => {
			({ locationEn, venueNameEn, streetAddressEn, districtEn, cityEn, countryEn } = keepEdits(sent, english(), {
				locationEn: event?.locationEn ?? '',
				venueNameEn: event?.venueNameEn ?? '',
				streetAddressEn: event?.streetAddressEn ?? '',
				districtEn: event?.districtEn ?? '',
				cityEn: event?.cityEn ?? '',
				countryEn: event?.countryEn ?? '',
			}));
		},
	});

	let locationEn = $state(event?.locationEn ?? "");
	let locationFr = $state(event?.locationFr ?? "");
	let venueNameEn = $state(event?.venueNameEn ?? "");
	let venueNameFr = $state(event?.venueNameFr ?? "");
	let streetAddressEn = $state(event?.streetAddressEn ?? "");
	let streetAddressFr = $state(event?.streetAddressFr ?? "");
	let districtEn = $state(event?.districtEn ?? "");
	let districtFr = $state(event?.districtFr ?? "");
	let cityEn = $state(event?.cityEn ?? "");
	let cityFr = $state(event?.cityFr ?? "");
	let postalCode = $state(event?.postalCode ?? "");
	let countryEn = $state(event?.countryEn ?? "");
	let countryFr = $state(event?.countryFr ?? "");

	/** Back to the saved venue and Time Zone (a published Event's
	 * « Annuler », issue 020). */
	export function restore() {
		locationFr = event?.locationFr ?? '';
		locationEn = event?.locationEn ?? '';
		venueNameFr = event?.venueNameFr ?? '';
		venueNameEn = event?.venueNameEn ?? '';
		streetAddressFr = event?.streetAddressFr ?? '';
		streetAddressEn = event?.streetAddressEn ?? '';
		districtFr = event?.districtFr ?? '';
		districtEn = event?.districtEn ?? '';
		cityFr = event?.cityFr ?? '';
		cityEn = event?.cityEn ?? '';
		postalCode = event?.postalCode ?? '';
		countryFr = event?.countryFr ?? '';
		countryEn = event?.countryEn ?? '';
		timeZone = event.timeZone;
	}

	/** What this tab holds now, saved or not: « À vérifier » and the tab
	 * marks follow it as it is typed (issue 021). */
	export function warningValues(): LieuValues {
		return { locationEn, locationFr };
	}

	// « Lieu en bref » follows the venue and the city as they are typed, until
	// someone writes a text of their own there: that one is never replaced.
	let filledFr = $state('');
	let filledEn = $state('');
	const briefFrom = (venue: string, city: string) => [venue, city].map((part) => part.trim()).filter(Boolean).join(', ');
	function fillBriefFr() {
		if (locationFr.trim() === filledFr) locationFr = filledFr = briefFrom(venueNameFr, cityFr);
	}
	function fillBriefEn() {
		if (locationEn.trim() === filledEn) locationEn = filledEn = briefFrom(venueNameEn, cityEn);
	}
</script>

{#snippet venueName()}
    <div>
        <label for="venueNameFr" class="block text-sm font-medium text-foreground-alt mb-2">Nom du lieu</label>
        <input id="venueNameFr" name="venueNameFr" type="text" bind:value={venueNameFr} onchange={fillBriefFr} placeholder="ex: Maison Lenoir" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
    </div>
{/snippet}

{#snippet streetAddress()}
    <div>
        <label for="streetAddressFr" class="block text-sm font-medium text-foreground-alt mb-2">Adresse</label>
        <input id="streetAddressFr" name="streetAddressFr" type="text" bind:value={streetAddressFr} placeholder="ex: 12 rue de Rivoli" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
    </div>
{/snippet}

{#snippet district()}
    <div>
        <label for="districtFr" class="block text-sm font-medium text-foreground-alt mb-2">Quartier</label>
        <input id="districtFr" name="districtFr" type="text" bind:value={districtFr} placeholder="ex: Le Marais" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
    </div>
{/snippet}

{#snippet postalCodeField()}
    <div>
        <label for="postalCode" class="block text-sm font-medium text-foreground-alt mb-2">Code postal</label>
        <input id="postalCode" name="postalCode" type="text" bind:value={postalCode} placeholder="ex: 75004" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
    </div>
{/snippet}

{#snippet city()}
    <div>
        <label for="cityFr" class="block text-sm font-medium text-foreground-alt mb-2">Ville</label>
        <input id="cityFr" name="cityFr" type="text" bind:value={cityFr} onchange={fillBriefFr} placeholder="ex: Paris" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
    </div>
{/snippet}

{#snippet country()}
    <div>
        <label for="countryFr" class="block text-sm font-medium text-foreground-alt mb-2">Pays</label>
        <input id="countryFr" name="countryFr" type="text" bind:value={countryFr} placeholder="ex: France" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
    </div>
{/snippet}

{#snippet brief()}
    <div>
        <label for="locationFr" class="block text-sm font-medium text-foreground-alt mb-2">Lieu en bref</label>
        <div class="relative">
            <MapPin size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input id="locationFr" name="locationFr" type="text" bind:value={locationFr} placeholder="ex: Jardin du Palais-Royal, Paris" class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent" />
        </div>
        <p class="text-xs text-muted-foreground mt-2">Affiché sur les cartes des événements et dans l’agenda des clients.</p>
    </div>
{/snippet}

<div class={past ? '' : 'bg-background rounded-lg border border-border-card p-4 lg:p-8'}>
    <form method="POST" action="?/updateEvent" use:enhance={save.enhance} class="space-y-6">
        {#if past}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {@render venueName()}
            {@render city()}
        </div>
        <details class="rounded-lg border border-border-card">
            <summary class="px-2.5 sm:px-4 py-3 cursor-pointer text-sm font-medium text-foreground-alt hover:text-foreground select-none">Adresse complète</summary>
            <div class="space-y-4 px-2.5 sm:px-4 pb-4">
                {@render streetAddress()}
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {@render district()}
                    {@render postalCodeField()}
                </div>
                {@render country()}
                {@render brief()}
                <TimeZoneField bind:value={timeZone} {zones} {locked} />
            </div>
        </details>
        {:else}
        {@render brief()}

        <!-- Venue Details -->
        <div class="space-y-4">
            <h2 class="text-sm font-medium text-foreground-alt">Détails du lieu</h2>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                {@render venueName()}
                {@render streetAddress()}
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                {@render district()}
                {@render postalCodeField()}
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                {@render city()}
                {@render country()}
            </div>
        </div>
        {/if}

        <EnglishVersion folded={past}>
            <div>
                <label for="locationEn" class="block text-sm font-medium text-foreground-alt mb-2">Lieu en bref (anglais)</label>
                <div class="relative">
                    <MapPin size={18} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input id="locationEn" name="locationEn" type="text" bind:value={locationEn} placeholder="ex: Palais-Royal Garden, Paris" class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent" />
                </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label for="venueNameEn" class="block text-sm font-medium text-foreground-alt mb-2">Nom du lieu (anglais)</label>
                    <input id="venueNameEn" name="venueNameEn" type="text" bind:value={venueNameEn} onchange={fillBriefEn} placeholder="ex: Maison Lenoir" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>
                <div>
                    <label for="streetAddressEn" class="block text-sm font-medium text-foreground-alt mb-2">Adresse (anglais)</label>
                    <input id="streetAddressEn" name="streetAddressEn" type="text" bind:value={streetAddressEn} placeholder="ex: 12 rue de Rivoli" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                    <label for="districtEn" class="block text-sm font-medium text-foreground-alt mb-2">Quartier (anglais)</label>
                    <input id="districtEn" name="districtEn" type="text" bind:value={districtEn} placeholder="ex: Le Marais" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>
                <div>
                    <label for="cityEn" class="block text-sm font-medium text-foreground-alt mb-2">Ville (anglais)</label>
                    <input id="cityEn" name="cityEn" type="text" bind:value={cityEn} onchange={fillBriefEn} placeholder="ex: Paris" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>
                <div>
                    <label for="countryEn" class="block text-sm font-medium text-foreground-alt mb-2">Pays (anglais)</label>
                    <input id="countryEn" name="countryEn" type="text" bind:value={countryEn} placeholder="ex: France" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>
            </div>
        </EnglishVersion>

        <!-- Time Zone of the venue (ADR 0006) -->
        {#if !past}<TimeZoneField bind:value={timeZone} {zones} {locked} />{/if}

        <!-- Hidden on a Draft, which saves itself (issue 018). -->
        <div data-editor-save class="flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-border-card">
            <SendButton busy={save.busy} doing="Enregistrement…"
                class="sm:ml-auto px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
            >
                Enregistrer
            </SendButton>
        </div>
    </form>
</div>
