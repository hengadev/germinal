<script lang="ts">
	// « Menus & tarifs » tab: the shared pricing editor (issues 022, 023,
	// 027) sums up the currency, Menus, Deposit and Refund Policy, edited in
	// modals; under it, each meal's Menu and price as a programme type with
	// exceptions (two panels, on the Days picked in « Dates & séances ») —
	// in one form, saved
	// with the `savePricing` action. The programme is read from the
	// Services and writes into the same drafts: nothing of it is stored.
	// The meals are those picked in « Dates & séances », saved or not: a new
	// one takes the usual Menu and price at once, to be saved with its Day.
	// On a Draft the tab saves itself as a whole, once valid and after
	// « Dates & séances » (issue 019, ADR 0010); a save coming back takes
	// its ids and generated English into the drafts without undoing what
	// was typed meanwhile.
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { reportChange, reportSave } from '#lib/utils/editor-save-form.ts';
	import { adoptSavedDrinkCards, adoptSavedExtras, adoptSavedMenus, followPickedMeals, keepEdits } from '#lib/utils/editor-refresh.ts';
	import { AUTOSAVE_ATTRIBUTE, tabSaving } from './editor-forms';
	import ProgrammeEditor from '#lib/components/admin/schedule/ProgrammeEditor.svelte';
	import {
		EMPTY_MEAL,
		Programme,
		type Kind,
		type MealPlan,
		type ScheduleSource,
		type Wording,
	} from '#lib/components/admin/schedule/programme.svelte.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { newMealLines } from '#lib/utils/editor-held.ts';
	import PricingEditor, {
		newPricingService,
		toDraftCurrency,
		toDraftDeposit,
		toDraftMenus,
		toDraftPricingServices,
		toDraftRefund,
		type DraftDeposit,
		type DraftMenu,
		type DraftPricingService,
		type DraftRefund,
	} from '#lib/components/admin/PricingEditor.svelte';
	import ExtrasEditor, { toDraftExtras, type DraftExtra } from '#lib/components/admin/ExtrasEditor.svelte';
	import { toDraftDrinkCards, type DraftDrinkCard } from '#lib/components/admin/DrinkCardEditor.svelte';
	import type { PricingEditorData } from '#lib/types/pricing-editor.ts';
	import type { PricingValues } from '#lib/utils/event-warnings-live.ts';

	let {
		data,
		meals,
		menusOnly = false,
		usual,
	}: {
		data: { pricing?: PricingEditorData };
		/** The meals picked in « Dates & séances »; left out, the saved ones. */
		meals?: { date: string; kind: Kind }[];
		menusOnly?: boolean;
		/** On the page of a past Event, the calendar of « Dates & séances » is the
		 * only one and gives each meal its Menu: what a new meal is offered. */
		usual?: () => Record<Kind, MealPlan> | undefined;
	} = $props();

	const toast = getToastContext();

	let menus: DraftMenu[] = $state(toDraftMenus(data.pricing));
	let refund: DraftRefund = $state(toDraftRefund(data.pricing));
	let deposit: DraftDeposit = $state(toDraftDeposit(data.pricing));
	let services: DraftPricingService[] = $state(toDraftPricingServices(data.pricing));
	let currency: string = $state(toDraftCurrency(data.pricing));
	let extras: DraftExtra[] = $state(toDraftExtras(data.pricing));
	let drinkCards: DraftDrinkCard[] = $state(toDraftDrinkCards(data.pricing));
	let editor: ReturnType<typeof PricingEditor> | undefined = $state();
	let extrasEditor: ReturnType<typeof ExtrasEditor> | undefined = $state();

	const findService = (date: string, kind: string) => services.find((service) => service.date === date && service.kind === kind);

	const source: ScheduleSource = {
		get days() {
			return [...new Set(services.map((service) => service.date))].sort();
		},
		meal(date, kind): MealPlan {
			const service = findService(date, kind);
			if (!service) return { ...EMPTY_MEAL };
			return { ...EMPTY_MEAL, served: true, menu: service.menuKey, drinks: service.drinkCardKey, price: service.price };
		},
		write(date, kind, field, value) {
			const service = findService(date, kind);
			if (!service) return;
			if (field === 'menu') service.menuKey = value as string;
			else if (field === 'drinks') service.drinkCardKey = value as string;
			else if (field === 'price') service.price = value as number | null;
		},
	};

	const programme = new Programme(source, 'tarifs');
	let schedule: ReturnType<typeof ProgrammeEditor> | undefined = $state();

	const menuOptions = $derived(
		menus.map((menu, index) => ({ key: menu.key, label: menu.nameFr.trim() || menu.nameEn.trim() || `Menu ${index + 1} (sans nom)` }))
	);
	const drinkCardOptions = $derived(
		drinkCards.map((card, index) => ({ key: card.key, label: card.nameFr.trim() || card.nameEn.trim() || `Carte ${index + 1} (sans nom)` }))
	);
	const words: Wording = {
		menuName: (key) => menuOptions.find((menu) => menu.key === key)?.label ?? 'Aucun menu',
		// Said only once the Event has a Drinks card, so a summary without
		// any stays « Menu · prix ».
		drinksName: (key) =>
			drinkCardOptions.length === 0 ? '' : (drinkCardOptions.find((card) => card.key === key)?.label ?? 'sans boissons'),
		// Menus-only mode (issue 082): no price to show, not even in a summary.
		price: (price) => (menusOnly ? '' : price === null ? 'prix non défini' : Number.isNaN(price) ? 'prix à corriger' : price === 0 ? 'gratuit' : formatCurrency(Math.round(price * 100), currency, 'fr-FR')),
	};

	// Drafts of meals un-picked since the last save, so picking one back
	// restores its Menu and price.
	let dropped = new Map<string, DraftPricingService>();

	// Follow « Dates & séances »: a meal still picked keeps its Menu and
	// price as typed; a new one takes the programme's.
	$effect(() => {
		const saved = toDraftPricingServices(data.pricing);
		const picked = meals ?? saved;
		untrack(() => {
			const added: { date: string; kind: Kind }[] = [];
			const next = followPickedMeals(services, picked, saved, dropped, (meal) => {
				added.push(meal);
				return newPricingService('', meal.date, meal.kind);
			});
			if (!next) return;
			services = next;
			programme.reinferServed();
			for (const { date, kind } of added) {
				const service = findService(date, kind);
				const plan = usual?.()?.[kind] ?? programme.plan[kind];
				if (!service || !plan.served) continue;
				service.menuKey = plan.menu;
				service.drinkCardKey = plan.drinks;
				service.price = plan.price;
			}
		});
	});

	/** The meals that « Dates & séances » has yet to save. */
	const unsavedMeals = $derived.by(() => {
		const saved = new Set(data.pricing?.services.map((service) => service.serviceId));
		return services.filter((service) => !saved.has(service.serviceId));
	});

	/** What the meals about to be added will cost, for the dialog that a
	 * published Event shows before a save. */
	export function addedMeals(): string[] {
		return menusOnly ? [] : newMealLines(unsavedMeals, currency);
	}

	/** A blocking field of a Service's price is in the programme: show
	 * that Service's Day. */
	function focusField(id: string) {
		const service = services.find((s) => id === `service-${s.serviceId}-price`);
		if (service && !document.getElementById(id)) {
			schedule?.select([service.date], service.kind);
			requestAnimationFrame(() => document.getElementById(`pricing-programme-sel-${service.kind}-price`)?.focus());
			return;
		}
		// Menus, Deposit and Refund Policy are in modals: open it first.
		if (editor?.reveal(id)) {
			setTimeout(() => document.getElementById(id)?.focus(), 60);
			return;
		}
		document.getElementById(id)?.focus();
	}

	// A Draft's autosave refused (issue 019): what blocks it shows in the
	// tab, following what is typed, until fixed — without a toast or moving
	// the cursor while the Admin types. An explicit save says it with a
	// toast and goes to the field.
	let refused = $state(false);
	/** A save was refused: the Extras say what is missing under the field. */
	let extrasAsked = $state(false);
	const shownBlocking = $derived(refused ? (editor?.firstBlockingField() ?? extrasEditor?.firstBlockingField() ?? null) : null);

	/** What a save sends, as it is typed then. */
	const held = () => ({
		menus: $state.snapshot(menus),
		drinkCards: $state.snapshot(drinkCards),
		extras: $state.snapshot(extras),
		refundTextEn: refund.textEn,
		clearing: new Set(services.filter((service) => service.clearLegacyPrices).map((service) => service.serviceId)),
	});
	let sent: ReturnType<typeof held>;
	function beforeSave({ formElement }: { formElement: HTMLFormElement }) {
		const blocking = editor?.firstBlockingField() ?? extrasEditor?.firstBlockingField() ?? null;
		if (blocking) {
			reportSave(formElement, { ok: false, reason: 'invalid', message: blocking.message });
			extrasAsked = true;
			if (formElement.closest(`[${AUTOSAVE_ATTRIBUTE}]`)) {
				refused = true;
				return false;
			}
			toast.error('Erreur', blocking.message);
			requestAnimationFrame(() => focusField(blocking.id));
			return false;
		}
		refused = false;
		extrasAsked = false;
		// Their Day could not be saved: their price waits with it.
		if (unsavedMeals.length > 0) {
			reportSave(formElement, { ok: false, reason: 'cancelled', message: 'enregistrez d’abord « Dates & séances ».' });
			return false;
		}
		sent = held();
	}
	// svelte-ignore state_referenced_locally (an Event does not become another kind of one)
	const save = tabSaving(toast, menusOnly ? 'Menus enregistrés' : 'Menus et tarifs enregistrés', {
		before: beforeSave,
		refresh: ({ menuIds, drinkCardIds, extraIds }) => adoptSaved(sent, menuIds, drinkCardIds, extraIds),
	});

	/**
	 * Take what a save made into the drafts, keeping what was typed since it
	 * started (issue 019): new Menus and Extras take their ids, and the English
	 * generated from the French is taken where not edited meanwhile.
	 */
	function adoptSaved(
		sent: { menus: DraftMenu[]; drinkCards: DraftDrinkCard[]; extras: DraftExtra[]; refundTextEn: string; clearing: Set<string> },
		menuIds: Record<string, string> | undefined,
		drinkCardIds: Record<string, string> | undefined,
		extraIds: Record<string, string> | undefined
	) {
		adoptSavedMenus(menus, sent.menus, toDraftMenus(data.pricing), menuIds);
		adoptSavedDrinkCards(drinkCards, sent.drinkCards, toDraftDrinkCards(data.pricing), drinkCardIds);
		adoptSavedExtras(extras, sent.extras, toDraftExtras(data.pricing), extraIds);
		({ textEn: refund.textEn } = keepEdits(
			{ textEn: sent.refundTextEn },
			{ textEn: refund.textEn },
			{ textEn: toDraftRefund(data.pricing).textEn }
		));
		// The legacy prices asked to be cleared are gone.
		for (const service of services) {
			if (service.clearLegacyPrices && sent.clearing.has(service.serviceId)) service.clearLegacyPrices = false;
		}
	}

	/** Back to the saved menus and prices — a published Event's
	 * « Annuler » (issue 020). A save keeps the drafts (`adoptSaved`). */
	export function restore() {
		refused = false;
		extrasAsked = false;
		dropped = new Map();
		menus = toDraftMenus(data.pricing);
		services = toDraftPricingServices(data.pricing);
		// The amount typed stays for « Changer » and back, a stored one first.
		deposit = toDraftDeposit(data.pricing, deposit);
		refund = toDraftRefund(data.pricing);
		currency = toDraftCurrency(data.pricing);
		extras = toDraftExtras(data.pricing);
		drinkCards = toDraftDrinkCards(data.pricing);
		programme.reinfer();
	}

	/** What this tab holds now, saved or not: « À vérifier » and the tab
	 * marks follow it as it is typed (issue 021). */
	export function warningValues(): PricingValues {
		return {
			services,
			menus: menus.map(({ key, nameFr, nameEn }) => ({ key, nameFr, nameEn })),
			drinkCards: drinkCards.map(({ key, nameFr, nameEn }) => ({ key, nameFr, nameEn })),
			extras: extras.filter((extra) => extra.active).map(({ key, nameFr, nameEn }) => ({ key, nameFr, nameEn })),
		};
	}

	let formEl: HTMLFormElement | undefined = $state();

	/** The Menu and the Drinks card of a meal, as typed; null while it has none of its own. */
	export function offeredAt(date: string, kind: Kind): { menu: string; drinks: string } | null {
		const service = findService(date, kind);
		return service ? { menu: service.menuKey, drinks: service.drinkCardKey } : null;
	}

	/** Give a meal its Menu or its Drinks card, from the calendar of the Days. */
	export function offer(date: string, kind: Kind, field: 'menu' | 'drinks', key: string) {
		const service = findService(date, kind) ?? [...dropped.values()].find((meal) => meal.date === date && meal.kind === kind);
		if (!service) return;
		// Typed in another form: this one says itself that it changes.
		reportChange(formEl);
		if (field === 'menu') service.menuKey = key;
		else service.drinkCardKey = key;
	}

	/** What the lists of the calendar show, and its words. */
	export function choices() {
		return { menus: menuOptions, drinkCards: drinkCardOptions, words };
	}

	export function createMenu(use: (key: string) => void) {
		editor?.createMenu(use);
	}

	export function createDrinkCard(use: (key: string) => void) {
		editor?.createDrinkCard(use);
	}

	/** Go to the field an « À vérifier » item asks for. */
	export function reveal(field: string) {
		const extra = /^extra-(.+)-(nameEn)$/.exec(field);
		if (extra) extrasEditor?.reveal(extra[1], extra[2]);
		else focusField(field);
	}
</script>

<!-- Why a Draft's autosave is held back (issue 019). -->
<div aria-live="polite">
	{#if shownBlocking}
		{@const field = shownBlocking}
		<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-6 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
			<p><span class="font-medium">Non enregistré :</span> {field.message}</p>
			<button type="button" onclick={() => focusField(field.id)} class="underline underline-offset-2 hover:text-red-900 dark:hover:text-red-200 transition-colors cursor-pointer">
				Corriger
			</button>
		</div>
	{/if}
</div>

<form bind:this={formEl} data-editor-form="pricing" method="POST" action="?/savePricing" use:enhance={save.enhance} novalidate class="space-y-8">
	<PricingEditor
		bind:this={editor}
		bind:menus
		bind:drinkCards
		bind:deposit
		bind:refund
		bind:services
		bind:currency
		currencyLocked={data.pricing?.currencyLocked ?? false}
		{menusOnly}
		daysTabName="Dates & séances"
		servicesList={!usual && services.some((service) => service.legacySeatings.length > 0)}
	>
		{#if usual}
			<!-- The calendar is the one of « Dates & séances ». -->
		{:else if services.length === 0}
			<p class="bg-background rounded-lg border border-border-card px-4 lg:px-6 py-6 text-sm text-muted-foreground">
				Aucun repas pour le moment : choisissez d’abord les jours et les repas dans l’onglet « Dates &amp; séances ».
			</p>
		{:else}
			<ProgrammeEditor
				bind:this={schedule}
				{programme}
				{words}
				menus={menuOptions}
				{currency}
				{menusOnly}
				drinkCards={drinkCardOptions}
				idPrefix="pricing-programme"
				onnewmenu={(use) => editor?.createMenu(use)}
				onnewdrinkscard={(use) => editor?.createDrinkCard(use)}
			/>
		{/if}
	</PricingEditor>

	{#if !menusOnly}
		<ExtrasEditor bind:this={extrasEditor} bind:extras {currency} refused={extrasAsked} />
	{/if}

	<!-- Hidden on a Draft, which saves itself (issue 019), and on a published
	     Event, which saves through its bar (issue 020). -->
	<div data-editor-save class="flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-border-card">
		<SendButton busy={save.busy} doing="Enregistrement…"
			class="sm:ml-auto px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
		>
			{menusOnly ? 'Enregistrer les menus' : 'Enregistrer les menus et tarifs'}
		</SendButton>
	</div>
</form>
