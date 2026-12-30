<script module lang="ts">
	// « Menus & tarifs » editor (issue 022): the Event's Menus, described
	// once (EN/FR), and for each Service (a Day's lunch or dinner) the Menu it
	// offers and its price per guest. The same Menu can be offered on several
	// Services at different prices; a price of zero is a free meal. A
	// Service without a price cannot be booked yet.
	// How the Event is paid lives here too: its Deposit rule (issue 023). Only
	// what fits that answer is shown — no Deposit to set when everything is paid
	// online, no Deposit nor refund when nothing is — and the Deposit each price
	// gives is worked out by the same Pricing module the booking uses.
	// And its Refund Policy (issue 027): a manual statement (EN/FR) or tiers
	// in hours before the Seating, entered in hours or days, with the policy
	// shown live as guests will read it.
	// And its currency (issue 042): one per Event, which every price, the
	// fixed Deposit and the live amounts are in; locked once the Event has a
	// Reservation.
	//
	// Fields only: the host page owns the drafts and the <form>. The editor
	// posts its payload as `pricing`; call `firstBlockingField()` before
	// submitting. Used by the event page's « Menus & tarifs » tab and the
	// new-event form, where the Services are the ones just picked (not saved
	// yet) and `serviceId` is a placeholder the server swaps for the real id.
	import type { MenuCourse, MenuDish, PricingEditorData } from '#lib/types/pricing-editor.ts';
	import { FULL_PAYMENT_DEPOSIT, STARTING_DEPOSIT_PERCENT, paymentWayOf, type PaymentWay } from '#lib/utils/pricing.ts';
	import {
		DEFAULT_REFUND_POLICY,
		EMPTY_MANUAL_REFUND_POLICY,
		refundableUntilTiers,
		type RefundPolicyType,
		type RefundTier,
	} from '#lib/utils/refund-policy.ts';
	import type { ServiceKind } from '#lib/utils/seating-times.ts';
	import { DEFAULT_EVENT_CURRENCY } from '#lib/utils/currency.ts';
	import AmountField from '#lib/components/AmountField.svelte';
	import DrinksCardEditor from '#lib/components/admin/DrinksCardEditor.svelte';
	import {
		drinkCardPayload,
		isValidDrinkPrice,
		newDrinkCard,
		toDraftDrinkCards,
		type DraftDrinkCard,
	} from './DrinkCardEditor.svelte';

	/** A dish as edited; `key` keeps its line while choices come and go. */
	export interface DraftDish extends MenuDish {
		key: number;
	}

	/** A Course as edited; `key` keeps its row while the list is reordered. */
	export interface DraftCourse extends Omit<MenuCourse, 'dishes'> {
		key: number;
		dishes: DraftDish[];
	}

	/** A Menu as edited: its Courses, then the note (`description`). */
	export interface DraftMenu {
		key: string;
		id: string | null;
		nameEn: string;
		nameFr: string;
		courses: DraftCourse[];
		descriptionEn: string;
		descriptionFr: string;
	}

	/** Labels offered for a Course; any other may be typed. */
	export const COURSE_LABELS: { fr: string; en: string }[] = [
		{ fr: 'Amuse-bouche', en: 'Amuse-bouche' },
		{ fr: 'Entrée', en: 'Starter' },
		{ fr: 'Poisson', en: 'Fish' },
		{ fr: 'Plat', en: 'Main course' },
		{ fr: 'Fromage', en: 'Cheese' },
		{ fr: 'Pré-dessert', en: 'Pre-dessert' },
		{ fr: 'Dessert', en: 'Dessert' },
		{ fr: 'Mignardises', en: 'Petits fours' },
	];

	export function newDish(): DraftDish {
		return {
			key: nextKey++,
			nameEn: '',
			nameFr: '',
			descriptionEn: '',
			descriptionFr: '',
			alternative: false,
			noteEn: '',
			noteFr: '',
		};
	}

	/** A new Course with one dish to write, labelled as the one that
	 * usually follows `after`. */
	export function newCourse(after?: Pick<MenuCourse, 'labelFr'>, labelFr?: string): DraftCourse {
		const i = after ? COURSE_LABELS.findIndex((label) => label.fr === after.labelFr) : -1;
		const label = labelFr
			? COURSE_LABELS.find((l) => l.fr === labelFr)
			: i === -1
				? undefined
				: COURSE_LABELS[Math.min(i + 1, COURSE_LABELS.length - 1)];
		return { key: nextKey++, labelFr: label?.fr ?? '', labelEn: label?.en ?? '', dishes: [newDish()] };
	}

	export interface DraftPricingService {
		serviceId: string;
		date: string;
		kind: ServiceKind;
		menuKey: string;
		/** Key of the meal's Drinks card (issue 087), '' for none. */
		drinkCardKey: string;
		/** Price in major units as typed; null when left blank (not set). */
		price: number | null;
		seatingCount: number;
		legacySeatings: PricingEditorData['services'][number]['legacySeatings'];
		clearLegacyPrices: boolean;
	}

	/** The Deposit rule as edited. `way` is how the Event is paid. The amount of a
	 * Deposit paid in part stays as typed while another way is picked: its unit, the
	 * percentage, the amount per person in major units. */
	export interface DraftDeposit {
		way: PaymentWay;
		unit: 'percent' | 'fixed';
		percent: number | null;
		fixed: number | null;
	}

	/** A tier as edited: its window in the chosen unit, as typed. */
	export interface DraftTier {
		key: number;
		amount: number | null;
		unit: 'hours' | 'days';
		percent: number | null;
	}

	export interface DraftRefund {
		type: RefundPolicyType;
		textEn: string;
		textFr: string;
		tiers: DraftTier[];
	}

	let nextKey = 0;

	export function toDraftMenus(pricing: PricingEditorData | undefined): DraftMenu[] {
		return (pricing?.menus ?? []).map((menu) => ({
			key: menu.id,
			id: menu.id,
			nameEn: menu.nameEn,
			nameFr: menu.nameFr,
			courses: menu.courses.map((course) => ({
				...course,
				key: nextKey++,
				dishes: course.dishes.map((dish) => ({
					...dish,
					descriptionEn: dish.descriptionEn ?? '',
					descriptionFr: dish.descriptionFr ?? '',
					noteEn: dish.noteEn ?? '',
					noteFr: dish.noteFr ?? '',
					key: nextKey++,
				})),
			})),
			descriptionEn: menu.descriptionEn ?? '',
			descriptionFr: menu.descriptionFr ?? '',
		}));
	}

	export function toDraftPricingServices(pricing: PricingEditorData | undefined): DraftPricingService[] {
		return (pricing?.services ?? []).map((service) => ({
			serviceId: service.serviceId,
			date: service.date,
			kind: service.kind,
			menuKey: service.menuId ?? '',
			drinkCardKey: service.drinkCardId ?? '',
			price: service.priceAmount === null ? null : service.priceAmount / 100,
			seatingCount: service.seatingCount,
			legacySeatings: service.legacySeatings,
			clearLegacyPrices: false,
		}));
	}

	/** A Service just picked on the Days picker: no Menu, no price yet. */
	export function newPricingService(serviceId: string, date: string, kind: ServiceKind): DraftPricingService {
		return {
			serviceId,
			date,
			kind,
			menuKey: '',
			drinkCardKey: '',
			price: null,
			seatingCount: 0,
			legacySeatings: [],
			clearLegacyPrices: false,
		};
	}

	/** The Event's Deposit rule; a new Event gets full payment online. `before`
	 * is the draft it takes the place of: a rule without an amount keeps its one. */
	export function toDraftDeposit(pricing: PricingEditorData | undefined, before?: DraftDeposit): DraftDeposit {
		const rule = pricing?.deposit ?? FULL_PAYMENT_DEPOSIT;
		const way = paymentWayOf(rule);
		const typed = before ?? { unit: 'percent' as const, percent: STARTING_DEPOSIT_PERCENT, fixed: null };
		if (way !== 'deposit') return { way, unit: typed.unit, percent: typed.percent, fixed: typed.fixed };
		return {
			way,
			unit: rule.type === 'fixed' ? 'fixed' : 'percent',
			percent: rule.type === 'percent' ? rule.value : typed.percent,
			fixed: rule.type === 'fixed' ? rule.value / 100 : typed.fixed,
		};
	}

	export function toDraftTiers(tiers: readonly RefundTier[]): DraftTier[] {
		return tiers.map((tier) => {
			const inDays = tier.hoursBefore > 0 && tier.hoursBefore % 24 === 0;
			return {
				key: nextKey++,
				amount: inDays ? tier.hoursBefore / 24 : tier.hoursBefore,
				unit: inDays ? 'days' : 'hours',
				percent: tier.percent,
			};
		});
	}

	/** The Event's Refund Policy as edited. `pricing` absent means a new
	 * Event, which gets the default policy (the column default). */
	export function toDraftRefund(pricing: PricingEditorData | undefined, isNew = false): DraftRefund {
		const policy = pricing?.refundPolicy ?? (isNew ? DEFAULT_REFUND_POLICY : EMPTY_MANUAL_REFUND_POLICY);
		return {
			type: policy.type,
			textEn: policy.textEn ?? '',
			textFr: policy.textFr ?? '',
			tiers: toDraftTiers(policy.tiers.length > 0 ? policy.tiers : refundableUntilTiers(24)),
		};
	}

	/** The Event's currency; a new Event is priced in euros. */
	export function toDraftCurrency(pricing: PricingEditorData | undefined): string {
		return pricing?.currency ?? DEFAULT_EVENT_CURRENCY;
	}

	export function newMenuKey(): string {
		return `new-${nextKey++}`;
	}

	export function newDrinkCardKey(): string {
		return `new-drink-${nextKey++}`;
	}

	export function newTierKey(): number {
		return nextKey++;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AlertTriangle, CalendarDays, ChevronDown, GlassWater, Lock, Plus, Trash2, UtensilsCrossed } from '@lucide/svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import EnglishVersion, { getEnglishAuto } from '#lib/components/admin/EnglishVersion.svelte';
	import MenuCardEditor from '#lib/components/admin/MenuCardEditor.svelte';
	import PaymentWayChoices from '#lib/components/admin/PaymentWayChoices.svelte';
	import { EVENT_CURRENCIES, formatCurrency, getCurrencySymbol } from '#lib/utils/currency.ts';
	import { clockText, longDay } from '#lib/utils/french-dates.ts';
	import type { PricingPayload } from '#lib/types/pricing-editor.ts';
	import {
		MAX_FIXED_DEPOSIT,
		isFullPayment,
		isValidDepositRule,
		priceReservation,
		startingDepositRule,
		type DepositRule,
	} from '#lib/utils/pricing.ts';
	import {
		ALWAYS_REFUNDABLE_TIERS,
		MAX_HOURS_BEFORE,
		MAX_REFUND_POLICY_TEXT,
		MAX_TIERS,
		NEVER_REFUNDABLE_TIERS,
		describeRefundPolicy,
		validateTiers,
		type RefundPolicy,
	} from '#lib/utils/refund-policy.ts';

	let {
		menus = $bindable(),
		drinkCards = $bindable(),
		deposit = $bindable(),
		refund = $bindable(),
		services = $bindable(),
		currency = $bindable(),
		currencyLocked = false,
		menusOnly = false,
		daysTabName,
		seatingCountOf,
		servicesList = true,
		children,
	}: {
		menus: DraftMenu[];
		/** The Event's Drinks cards (issue 087), like its Menus. */
		drinkCards: DraftDrinkCard[];
		deposit: DraftDeposit;
		refund: DraftRefund;
		services: DraftPricingService[];
		/** The Event's currency (issue 042). */
		currency: string;
		/** The Event has a Reservation: the currency can no longer change, and
		 * « Changer » says that those made stay as they are. */
		currencyLocked?: boolean;
		/** Menus-only mode (issue 082): a Portfolio-only Event's « Menus »
		 * tab — prices, currency, Deposit and refund stay hidden, their
		 * validation with them. */
		menusOnly?: boolean;
		/** The tab where Days and meals are picked, named in the empty state. */
		daysTabName: string;
		/** Live Seating count per Service, when the host edits Seatings
		 * alongside (new-event form); else the saved count is shown. */
		seatingCountOf?: (serviceId: string) => number;
		/** Off when the host edits each Service's Menu and price itself
		 * (the programme of « Menus & tarifs »). */
		servicesList?: boolean;
		/** Shown under the summary of Menus, currency and payment rules
		 * (the host's Menu and price per meal). */
		children?: Snippet;
	} = $props();

	// Menus, Deposit and Refund Policy are edited in modals over the tab;
	// their summary stays in view. What is typed there goes into the drafts
	// like any field: « Terminé » only closes.
	let menusOpen = $state(false);
	let depositOpen = $state(false);
	let refundOpen = $state(false);
	/** « Changer » how the Event is paid. */
	let payingOpen = $state(false);
	const uid = $props.id();
	/** The Menu shown in the Menus modal, and in which language. */
	let shownMenu: string | null = $state(null);
	let menuEnglish = $state(false);
	/** The Menu asked about before it is deleted. */
	let deleting: DraftMenu | null = $state(null);
	let deleteOpen = $state(false);
	/** The Menu created from a meal's « + Nouveau menu… », offered there on « Terminé ». */
	let creating: { key: string; use: (key: string) => void } | null = null;
	/** The Drinks cards' modal, like the Menus' (issue 087). */
	let drinksOpen = $state(false);
	let shownDrinkCard: string | null = $state(null);
	let drinksEnglish = $state(false);
	let deletingDrinkCard: DraftDrinkCard | null = $state(null);
	let deleteDrinksOpen = $state(false);
	let creatingDrinks: { key: string; use: (key: string) => void } | null = null;
	/** A name was asked for and not given: said under its field. */
	let menuRefused = $state(false);
	let drinksRefused = $state(false);

	const englishAuto = getEnglishAuto();

	/** An empty price field: the price is not set yet. */
	function isBlank(price: number | null | undefined | ''): boolean {
		return price === null || price === undefined || price === '';
	}

	/** A typed price is valid when it is a non-negative amount to the cent. */
	function isValidPrice(price: number | null): boolean {
		return price !== null && Number.isFinite(price) && price >= 0 && Math.abs(Math.round(price * 100) - price * 100) < 1e-6;
	}

	/** The rule as posted, or null while what is typed is not valid. */
	const depositRule: DepositRule | null = $derived.by(() => {
		if (deposit.way !== 'deposit') return startingDepositRule(deposit.way);
		let rule: DepositRule;
		if (deposit.unit === 'percent') {
			// 100 % is not a part: it is the answer « Tout en ligne ».
			if (isBlank(deposit.percent) || Number(deposit.percent) > 99) return null;
			rule = { type: 'percent', value: Number(deposit.percent) };
		} else {
			if (isBlank(deposit.fixed) || !isValidPrice(deposit.fixed)) return null;
			rule = { type: 'fixed', value: Math.round((deposit.fixed as number) * 100) };
		}
		return isValidDepositRule(rule) ? rule : null;
	});

	/** What one guest pays online and at the venue for a Service's price,
	 * per the rule being edited (same Pricing module as the booking). */
	function depositPreview(service: DraftPricingService): string | null {
		if (isBlank(service.price) || !isValidPrice(service.price) || !depositRule) return null;
		const unitPrice = Math.round((service.price as number) * 100);
		if (unitPrice === 0) return 'Repas gratuit : rien à régler.';
		const price = priceReservation({ unitPrice, seats: 1, deposit: depositRule });
		const amount = (value: number) => formatCurrency(value, currency, 'fr-FR');
		if (price.balance === 0) {
			return isFullPayment(depositRule)
				? `Paiement intégral en ligne : ${amount(price.deposit)} par personne.`
				: `Acompte : ${amount(price.deposit)} par personne (le prix entier) — rien à régler sur place.`;
		}
		if (price.deposit === 0) {
			return `Pas d’acompte : ${amount(price.balance)} par personne à régler sur place.`;
		}
		return `Acompte : ${amount(price.deposit)} par personne — reste ${amount(price.balance)} à régler sur place.`;
	}

	/** The last amount that was right: while another is typed, the window keeps the
	 * place of what it gives, and does not jump at each key. */
	let lastDepositRule = startingDepositRule('deposit');
	const shownDepositRule = $derived.by(() => (depositRule ? (lastDepositRule = depositRule) : lastDepositRule));

	/** A part paid online, in a sentence. */
	const depositSummary = $derived.by(() => {
		const part =
			shownDepositRule.type === 'percent'
				? `${shownDepositRule.value}\u00a0% du prix`
				: `${formatCurrency(shownDepositRule.value, currency, 'fr-FR')} par personne`;
		return `${part} en ligne à la réservation, le reste sur place.`;
	});

	/** A part paid online, in a word or two, on its button. */
	const depositShort = $derived.by(() => {
		if (!depositRule) return 'à compléter';
		if (depositRule.type === 'percent') return `${depositRule.value} % du prix`;
		return `${formatCurrency(depositRule.value, currency, 'fr-FR')} / personne`;
	});

	/** How the Event is paid, on the line above the buttons. */
	const PAYMENT_LINES: Record<PaymentWay, string> = {
		online: 'tout en ligne',
		deposit: 'un acompte en ligne',
		on_site: 'tout sur place',
	};

	/** What the rule gives on each meal's usual price (the price most of
	 * its Services have), for one guest. */
	const depositExamples = $derived.by(() => {
		const examples: { kind: ServiceKind; text: string }[] = [];
		for (const kind of ['lunch', 'dinner'] as const) {
			const counts = new Map<number, number>();
			for (const service of services) {
				if (service.kind !== kind || isBlank(service.price) || !isValidPrice(service.price)) continue;
				const unitPrice = Math.round((service.price as number) * 100);
				counts.set(unitPrice, (counts.get(unitPrice) ?? 0) + 1);
			}
			const usual = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
			if (usual === undefined) continue;
			const amount = (value: number) => formatCurrency(value, currency, 'fr-FR');
			const price = priceReservation({ unitPrice: usual, seats: 1, deposit: shownDepositRule });
			const text =
				usual === 0
					? 'gratuit'
					: price.balance === 0
						? `${amount(usual)} → ${amount(price.deposit)} en ligne`
						: price.deposit === 0
							? `${amount(usual)} → ${amount(price.balance)} sur place`
							: `${amount(usual)} → ${amount(price.deposit)} en ligne, ${amount(price.balance)} sur place`;
			examples.push({ kind, text: `${MEAL_LABEL[kind]} ${text}` });
		}
		return examples;
	});

	/** The tiers as posted (hours, largest window first), or null while what
	 * is typed is not valid. */
	const refundTiers: RefundTier[] | null = $derived.by(() => {
		const tiers: RefundTier[] = [];
		for (const tier of refund.tiers) {
			if (isBlank(tier.amount) || isBlank(tier.percent)) return null;
			const amount = Number(tier.amount);
			tiers.push({ hoursBefore: tier.unit === 'days' ? amount * 24 : amount, percent: Number(tier.percent) });
		}
		return validateTiers(tiers);
	});

	/** The policy as posted, or null while invalid. A manual policy keeps
	 * the tiers typed so far when they are valid. */
	const refundPolicy: RefundPolicy | null = $derived.by(() => {
		const textEn = refund.textEn.trim();
		const textFr = refund.textFr.trim();
		if (textEn.length > MAX_REFUND_POLICY_TEXT || textFr.length > MAX_REFUND_POLICY_TEXT) return null;
		if (refund.type === 'rules' && !refundTiers) return null;
		return { type: refund.type, textEn: textEn || null, textFr: textFr || null, tiers: refundTiers ?? [] };
	});

	/** The policy as guests will read it, in French and English. */
	const refundPreview = $derived.by(() => {
		if (!refundPolicy) return null;
		const options = { fullPayment: depositRule ? isFullPayment(depositRule) : false };
		return {
			fr: describeRefundPolicy(refundPolicy, 'fr', options),
			en: describeRefundPolicy(refundPolicy, 'en', options),
		};
	});

	/** The policy in a few words, on its button. */
	const refundShort = $derived.by(() => {
		if (!refundPolicy) return 'à compléter';
		if (refund.type === 'manual') return 'texte libre';
		const preset = REFUND_PRESETS.find((p) => isPreset(p.tiers));
		if (preset) return preset.short;
		return `${refund.tiers.length} palier${refund.tiers.length > 1 ? 's' : ''}`;
	});

	function applyRefundPreset(tiers: readonly RefundTier[]) {
		refund.tiers = toDraftTiers(tiers);
	}

	/** Whether the typed tiers are exactly these (to mark the preset). */
	function isPreset(tiers: readonly RefundTier[]): boolean {
		return refundTiers !== null && JSON.stringify(refundTiers) === JSON.stringify(tiers);
	}

	const REFUND_PRESETS: { label: string; short: string; tiers: readonly RefundTier[] }[] = [
		{ label: 'Remboursable jusqu’à 24 h avant', short: 'jusqu’à 24 h avant', tiers: refundableUntilTiers(24) },
		{ label: 'Remboursable jusqu’à 48 h avant', short: 'jusqu’à 48 h avant', tiers: refundableUntilTiers(48) },
		{ label: 'Remboursable jusqu’à 7 jours avant', short: 'jusqu’à 7 jours avant', tiers: refundableUntilTiers(168) },
		{ label: 'Toujours remboursable', short: 'toujours', tiers: ALWAYS_REFUNDABLE_TIERS },
		{ label: 'Jamais remboursable', short: 'jamais', tiers: NEVER_REFUNDABLE_TIERS },
	];

	function addRefundTier() {
		const last = refund.tiers[refund.tiers.length - 1];
		refund.tiers.push({ key: newTierKey(), amount: 0, unit: last?.unit ?? 'hours', percent: 0 });
	}

	function removeRefundTier(index: number) {
		refund.tiers.splice(index, 1);
	}

	const payload = $derived(
		JSON.stringify({
			menus: menus.map((menu) => ({
				key: menu.key,
				id: menu.id,
				nameEn: menu.nameEn.trim(),
				nameFr: menu.nameFr.trim(),
				// A dish or Course not written yet is not saved.
				courses: menu.courses
					.map((course) => ({
						labelEn: course.labelEn.trim(),
						labelFr: course.labelFr.trim(),
						dishes: course.dishes
							.filter((dish) => (dish.nameFr ?? '').trim())
							.map((dish) => ({
								nameEn: (dish.nameEn ?? '').trim(),
								nameFr: (dish.nameFr ?? '').trim(),
								descriptionEn: (dish.descriptionEn ?? '').trim() || null,
								descriptionFr: (dish.descriptionFr ?? '').trim() || null,
								alternative: dish.alternative,
								noteEn: (dish.noteEn ?? '').trim() || null,
								noteFr: (dish.noteFr ?? '').trim() || null,
							})),
					}))
					.filter((course) => course.dishes.length > 0),
				descriptionEn: menu.descriptionEn.trim() || null,
				descriptionFr: menu.descriptionFr.trim() || null,
			})),
			drinkCards: drinkCards.map(drinkCardPayload),
			services: services.map((service) => ({
				serviceId: service.serviceId,
				menuKey: service.menuKey === '' ? null : service.menuKey,
				drinkCardKey: service.drinkCardKey === '' ? null : service.drinkCardKey,
				// What is not an amount is sent as -1, never as « no price ».
				priceAmount: isBlank(service.price) ? null : isValidPrice(service.price) ? Math.round((service.price as number) * 100) : -1,
				clearLegacyPrices: service.clearLegacyPrices,
			})),
			currency,
			// An invalid rule is caught before posting (firstBlockingField).
			deposit: depositRule ?? undefined,
			refundPolicy: refundPolicy ?? undefined,
		} satisfies PricingPayload)
	);

	const MEAL_LABEL = { lunch: 'Déjeuner', dinner: 'Dîner' } as const;

	function dayLabel(date: string): string {
		return longDay(date);
	}

	function menuLabel(menu: DraftMenu, index: number): string {
		return menu.nameFr.trim() || menu.nameEn.trim() || `Menu ${index + 1} (sans nom)`;
	}

	function servicesOffering(menu: DraftMenu): number {
		return services.filter((service) => service.menuKey === menu.key).length;
	}

	function mealsOffering(menu: DraftMenu): string {
		const offered = services.filter((service) => service.menuKey === menu.key);
		const listed = offered.slice(0, 4).map((service) => `${MEAL_LABEL[service.kind].toLowerCase()} du ${dayLabel(service.date)}`);
		return listed.join(', ') + (offered.length > 4 ? `… (+${offered.length - 4})` : '');
	}

	function drinkCardLabel(card: DraftDrinkCard, index: number): string {
		return card.nameFr.trim() || card.nameEn.trim() || `Carte ${index + 1} (sans nom)`;
	}

	function servicesOfferingDrinkCard(card: DraftDrinkCard): number {
		return services.filter((service) => service.drinkCardKey === card.key).length;
	}

	function mealsOfferingDrinkCard(card: DraftDrinkCard): string {
		const offered = services.filter((service) => service.drinkCardKey === card.key);
		const listed = offered.slice(0, 4).map((service) => `${MEAL_LABEL[service.kind].toLowerCase()} du ${dayLabel(service.date)}`);
		return listed.join(', ') + (offered.length > 4 ? `… (+${offered.length - 4})` : '');
	}

	function addDrinkCard(): string {
		const key = newDrinkCardKey();
		drinkCards.push(newDrinkCard(key));
		shownDrinkCard = key;
		drinksEnglish = false;
		drinksRefused = false;
		setTimeout(() => document.getElementById(`drink-${key}-nameFr`)?.focus(), MODAL_RENDER_MS);
		return key;
	}

	/** Something was written in the card: it is worth keeping. */
	function drinkCardTouched(card: DraftDrinkCard): boolean {
		return Boolean(
			card.nameFr.trim() || card.nameEn.trim() ||
				card.sections.some((section) => section.drinks.some((drink) => drink.nameFr.trim() || drink.descriptionFr.trim()))
		);
	}

	/** « Terminé »: the window stays open on what the save would refuse. A new
	 * card left blank is simply dropped, as on any close. */
	function doneDrinks() {
		for (const card of drinkCards) {
			if (card.key === creatingDrinks?.key && !drinkCardTouched(card)) continue;
			const named = Boolean(card.nameFr.trim());
			const priced = card.sections
				.flatMap((section) => section.drinks.map((drink) => ({ section, drink })))
				.find(({ drink }) => !isValidDrinkPrice(drink.price));
			if (named && !priced) continue;
			shownDrinkCard = card.key;
			drinksEnglish = false;
			drinksRefused = true;
			const field = named && priced ? `section-${priced.section.key}-drink-${priced.drink.key}-price` : 'nameFr';
			setTimeout(() => document.getElementById(`drink-${card.key}-${field}`)?.focus(), MODAL_RENDER_MS);
			return;
		}
		drinksOpen = false;
	}

	function openDrinks() {
		// No card yet: straight to the name of the first one.
		if (drinkCards.length === 0) return createDrinkCard(() => {});
		drinksRefused = false;
		if (!drinkCards.some((card) => card.key === shownDrinkCard)) shownDrinkCard = drinkCards[0]?.key ?? null;
		drinksOpen = true;
	}

	function askRemoveDrinkCard() {
		deletingDrinkCard = drinkCards.find((card) => card.key === shownDrinkCard) ?? null;
		deleteDrinksOpen = deletingDrinkCard !== null;
	}

	/** Deleting a Drinks card in use leaves its meals without one. */
	function removeDrinkCard(index: number) {
		deleteDrinksOpen = false;
		if (index === -1) return;
		const [card] = drinkCards.splice(index, 1);
		for (const service of services) if (service.drinkCardKey === card.key) service.drinkCardKey = '';
		shownDrinkCard = drinkCards[Math.max(0, index - 1)]?.key ?? null;
	}

	/** Open the Drinks modal on a new, blank card; on « Terminé », `use` it
	 * if it was named or written, else drop it. */
	export function createDrinkCard(use: (key: string) => void) {
		creatingDrinks = { key: addDrinkCard(), use };
		drinksOpen = true;
	}

	$effect(() => {
		if (drinksOpen || !creatingDrinks) return;
		const { key, use } = creatingDrinks;
		creatingDrinks = null;
		const index = drinkCards.findIndex((card) => card.key === key);
		if (index === -1) return;
		if (drinkCardTouched(drinkCards[index])) use(key);
		else drinkCards.splice(index, 1);
	});

	function addMenu(): string {
		const key = newMenuKey();
		const courses = ['Entrée', 'Plat', 'Dessert'].map((label) => newCourse(undefined, label));
		menus.push({ key, id: null, nameEn: '', nameFr: '', courses, descriptionEn: '', descriptionFr: '' });
		shownMenu = key;
		menuEnglish = false;
		menuRefused = false;
		setTimeout(() => document.getElementById(`menu-${key}-nameFr`)?.focus(), MODAL_RENDER_MS);
		return key;
	}

	/** Something was written in the Menu: it is worth keeping. */
	function menuTouched(menu: DraftMenu): boolean {
		return Boolean(
			menu.nameFr.trim() || menu.nameEn.trim() || menu.descriptionFr.trim() || menu.descriptionEn.trim() ||
				menu.courses.some((c) => c.dishes.some((d) => (d.nameFr ?? '').trim() || (d.descriptionFr ?? '').trim()))
		);
	}

	/** « Terminé »: the window stays open on a Menu without a name. A new one
	 * left blank is simply dropped, as on any close. */
	function doneMenus() {
		const unnamed = menus.find((menu) => !menu.nameFr.trim() && !(menu.key === creating?.key && !menuTouched(menu)));
		if (!unnamed) {
			menusOpen = false;
			return;
		}
		shownMenu = unnamed.key;
		menuEnglish = false;
		menuRefused = true;
		setTimeout(() => document.getElementById(`menu-${unnamed.key}-nameFr`)?.focus(), MODAL_RENDER_MS);
	}

	function openMenus() {
		// No Menu yet: straight to the name of the first one.
		if (menus.length === 0) return createMenu(() => {});
		menuRefused = false;
		if (!menus.some((menu) => menu.key === shownMenu)) shownMenu = menus[0]?.key ?? null;
		menusOpen = true;
	}

	function askRemoveMenu() {
		deleting = menus.find((menu) => menu.key === shownMenu) ?? null;
		deleteOpen = deleting !== null;
	}

	/** Deleting a Menu in use leaves its meals without a Menu. */
	function removeMenu(index: number) {
		deleteOpen = false;
		if (index === -1) return;
		const [menu] = menus.splice(index, 1);
		for (const service of services) if (service.menuKey === menu.key) service.menuKey = '';
		shownMenu = menus[Math.max(0, index - 1)]?.key ?? null;
	}

	/** Open the Menus on a new, blank Menu; on « Terminé », `use` it if it
	 * was named, else drop it. */
	export function createMenu(use: (key: string) => void) {
		creating = { key: addMenu(), use };
		menusOpen = true;
	}

	$effect(() => {
		if (menusOpen || !creating) return;
		const { key, use } = creating;
		creating = null;
		const index = menus.findIndex((menu) => menu.key === key);
		if (index === -1) return;
		if (menuTouched(menus[index])) use(key);
		else menus.splice(index, 1);
	});

	/** Time for a modal just opened to render its fields. */
	const MODAL_RENDER_MS = 60;

	/** Open the modal holding a field (a blocking field to correct); true
	 * when one opened, its fields rendered after `MODAL_RENDER_MS`. */
	export function reveal(id: string): boolean {
		if (id.startsWith('menu-')) {
			const menu = menus.find((m) => id.startsWith(`menu-${m.key}-`));
			if (menu) shownMenu = menu.key;
			menuEnglish = id.endsWith('En');
			menuRefused = id.endsWith('nameFr');
			menusOpen = true;
		}
		else if (id.startsWith('drink-')) {
			const card = drinkCards.find((c) => id.startsWith(`drink-${c.key}-`));
			if (card) shownDrinkCard = card.key;
			drinksEnglish = id.endsWith('En');
			drinksRefused = id.endsWith('nameFr');
			drinksOpen = true;
		}
		else if (id.startsWith('deposit-')) depositOpen = true;
		else if (id.startsWith('refund-')) refundOpen = true;
		else return false;
		return true;
	}

	/** First field that blocks the save, with the message to show. */
	export function firstBlockingField(): { id: string; message: string } | null {
		for (const [index, menu] of menus.entries()) {
			if (!menu.nameFr.trim()) {
				return { id: `menu-${menu.key}-nameFr`, message: `Le menu ${index + 1} doit avoir un nom en français.` };
			}
		}
		for (const [index, card] of drinkCards.entries()) {
			if (!card.nameFr.trim()) {
				return { id: `drink-${card.key}-nameFr`, message: `La carte des boissons ${index + 1} doit avoir un nom en français.` };
			}
			for (const section of card.sections) {
				for (const drink of section.drinks) {
					if (!isValidDrinkPrice(drink.price)) {
						const label = drink.nameFr.trim() || 'une boisson';
						return {
							id: `drink-${card.key}-section-${section.key}-drink-${drink.key}-price`,
							message: `Prix invalide pour « ${label} » : un montant positif ou nul, au centime près, ou vide.`,
						};
					}
				}
			}
		}
		if (!menusOnly) {
		if (!depositRule) {
			return deposit.unit === 'percent'
				? { id: 'deposit-percent', message: 'Pourcentage d’acompte invalide : saisissez un nombre entier de 1 à 99.' }
				: {
					id: 'deposit-fixed',
					message: `Acompte fixe invalide : saisissez un montant par personne supérieur à zéro, au centime près (${MAX_FIXED_DEPOSIT / 100} au plus).`,
				};
		}
		// Nothing paid online, nothing to refund: the policy is out of reach, and
		// what is stored stays.
		if (!refundPolicy && deposit.way !== 'on_site') {
			if (refund.textEn.trim().length > MAX_REFUND_POLICY_TEXT || refund.textFr.trim().length > MAX_REFUND_POLICY_TEXT) {
				return { id: 'refund-textFr', message: `Le texte de la politique de remboursement dépasse ${MAX_REFUND_POLICY_TEXT} caractères.` };
			}
			return {
				id: refund.tiers.length > 0 ? `refund-tier-${refund.tiers[0].key}-amount` : 'refund-add-tier',
				message:
					`Paliers de remboursement invalides : de 1 à ${MAX_TIERS} paliers, chacun avec un délai différent ` +
					`(nombre entier, ${MAX_HOURS_BEFORE / 24} jours au plus) et un pourcentage entier de 0 à 100 qui ` +
					'diminue à mesure que la séance approche.',
			};
		}
		for (const service of services) {
			const label = `${MEAL_LABEL[service.kind].toLowerCase()} du ${dayLabel(service.date)}`;
			const blank = isBlank(service.price);
			if (!blank && !isValidPrice(service.price)) {
				return {
					id: `service-${service.serviceId}-price`,
					message: `Prix invalide pour le ${label} : saisissez un montant positif ou nul, au centime près.`,
				};
			}
			if (blank && service.clearLegacyPrices) {
				return {
					id: `service-${service.serviceId}-price`,
					message: `Renseignez le prix du ${label} avant d’y aligner les séances à l’ancien tarif.`,
				};
			}
		}
		}
		return null;
	}

	const INPUT_CLASS =
		'w-full px-3 py-2 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
	const LABEL_CLASS = 'block text-xs font-medium text-foreground-alt mb-1';
</script>

<div class="space-y-4">
	<input type="hidden" name="pricing" value={payload} />

	{#if !menusOnly}
		<p class="flex flex-wrap items-center gap-x-2 text-sm text-foreground">
			<span>Paiement&nbsp;: {PAYMENT_LINES[deposit.way]}</span>
			<span aria-hidden="true">·</span>
			<button
				type="button"
				onclick={() => (payingOpen = true)}
				class="inline-flex min-h-11 items-center rounded-md font-medium underline underline-offset-4 decoration-foreground/30 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none cursor-pointer pointer-fine:min-h-8"
			>
				Changer
			</button>
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Devise, menus et paiement">
		{#if !menusOnly}
		<label
			class="relative inline-flex items-center gap-2 h-9 px-3 text-sm rounded-lg border border-border-input bg-background text-foreground hover:bg-muted cursor-pointer focus-within:ring-2 focus-within:ring-foreground {currencyLocked ? 'opacity-60 cursor-not-allowed' : ''}"
			title={currencyLocked
				? 'L’événement a déjà des réservations : la devise ne peut plus changer, pour que les montants déjà réglés restent cohérents.'
				: 'Pour tout l’événement : prix des repas, acompte fixe, codes promo et paiement en ligne.'}
		>
			<span class="text-muted-foreground">Devise</span>
			<span class="font-medium tabular-nums">{currency}</span>
			{#if currencyLocked}<Lock size={13} class="text-muted-foreground" aria-hidden="true" />{:else}<ChevronDown size={14} class="text-muted-foreground" aria-hidden="true" />{/if}
			<select
				id="event-currency"
				bind:value={currency}
				disabled={currencyLocked}
				aria-label="Devise de l’événement"
				class="absolute inset-0 opacity-0 cursor-pointer disabled:cursor-not-allowed"
			>
				{#each EVENT_CURRENCIES as code (code)}
					<option value={code}>{code}</option>
				{/each}
			</select>
		</label>
		{/if}

		<button type="button" onclick={openMenus} class="inline-flex items-center gap-2 h-9 px-3 text-sm rounded-lg border border-border-input bg-background text-foreground hover:bg-muted cursor-pointer" title={menus.map(menuLabel).join(' · ') || undefined}>
			{#if menus.length === 0}
				<Plus size={14} aria-hidden="true" /> Créer un menu
			{:else}
				<UtensilsCrossed size={14} class="text-foreground-alt" aria-hidden="true" />
				Menus <span class="text-foreground-alt tabular-nums">· {menus.length}</span>
			{/if}
		</button>

		<button type="button" onclick={openDrinks} class="inline-flex items-center gap-2 h-9 px-3 text-sm rounded-lg border border-border-input bg-background text-foreground hover:bg-muted cursor-pointer" title={drinkCards.map(drinkCardLabel).join(' · ') || undefined}>
			{#if drinkCards.length === 0}
				<Plus size={14} aria-hidden="true" /> Créer une carte des boissons
			{:else}
				<GlassWater size={14} class="text-foreground-alt" aria-hidden="true" />
				Boissons <span class="text-foreground-alt tabular-nums">· {drinkCards.length}</span>
			{/if}
		</button>

		{#if !menusOnly}
		{#if deposit.way === 'deposit'}
		<button type="button" onclick={() => (depositOpen = true)} class="inline-flex items-center gap-2 h-9 px-3 text-sm whitespace-nowrap rounded-lg border border-border-input bg-background text-foreground hover:bg-muted cursor-pointer" title={depositRule ? depositSummary : undefined}>
			Acompte
			<span class="tabular-nums {depositRule ? 'text-foreground-alt' : 'text-amber-700 dark:text-amber-300'}">· {depositShort}</span>
		</button>
		{/if}

		{#if deposit.way !== 'on_site'}
		<button type="button" onclick={() => (refundOpen = true)} class="inline-flex items-center gap-2 h-9 px-3 text-sm rounded-lg border border-border-input bg-background text-foreground hover:bg-muted cursor-pointer" title={refundPreview?.fr || undefined}>
			Remboursement
			<span class={refundPreview ? 'text-foreground-alt' : 'text-amber-700 dark:text-amber-300'}>· {refundShort}</span>
		</button>
		{/if}
		{/if}
	</div>

	{@render children?.()}

	<Modal bind:isOpen={menusOpen} wide title="Menus" description="Chaque menu est décrit une fois, tel que les clients le liront ; son prix se règle repas par repas.">
		<MenuCardEditor
			{menus}
			bind:selected={shownMenu}
			bind:english={menuEnglish}
			{englishAuto}
			{menuLabel}
			refused={menuRefused}
			offering={servicesOffering}
			onadd={() => addMenu()}
		/>
		<div class="flex justify-end gap-2 pt-4">
			{#if menus.some((menu) => menu.key === shownMenu)}
				<button
					type="button"
					onclick={askRemoveMenu}
					class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-red-300 dark:border-red-800 bg-background text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 transition-colors cursor-pointer"
				>
					<Trash2 size={16} aria-hidden="true" /> Supprimer ce menu
				</button>
			{/if}
			{@render done(doneMenus)}
		</div>
	</Modal>

	<Modal bind:isOpen={drinksOpen} wide title="Cartes des boissons" description="Chaque carte est décrite une fois, telle que les clients la liront ; les boissons sont réglées sur place, un repas peut en proposer une ou aucune.">
		<DrinksCardEditor
			cards={drinkCards}
			bind:selected={shownDrinkCard}
			bind:english={drinksEnglish}
			{englishAuto}
			cardLabel={drinkCardLabel}
			refused={drinksRefused}
			offering={servicesOfferingDrinkCard}
			onadd={() => addDrinkCard()}
		/>
		<div class="flex justify-end gap-2 pt-4">
			{#if drinkCards.some((card) => card.key === shownDrinkCard)}
				<button
					type="button"
					onclick={askRemoveDrinkCard}
					class="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-red-300 dark:border-red-800 bg-background text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 transition-colors cursor-pointer"
				>
					<Trash2 size={16} aria-hidden="true" /> Supprimer cette carte
				</button>
			{/if}
			{@render done(doneDrinks)}
		</div>
	</Modal>

	<Modal bind:isOpen={deleteDrinksOpen} title="Supprimer « {deletingDrinkCard ? drinkCardLabel(deletingDrinkCard, drinkCards.indexOf(deletingDrinkCard)) : ''} » ?">
		{#if deletingDrinkCard}
			{@const used = servicesOfferingDrinkCard(deletingDrinkCard)}
			<p class="text-sm text-foreground-alt">
				{#if used === 0}
					Cette carte n’est proposée sur aucun repas. Ses sections et sa note seront perdues.
				{:else}
					Cette carte est proposée sur {used} repas : {mealsOfferingDrinkCard(deletingDrinkCard)}. Ces repas resteront sans carte des boissons, et ses sections et sa note seront perdues.
				{/if}
			</p>
			<div class="flex justify-end gap-2 pt-6">
				<button type="button" onclick={() => (deleteDrinksOpen = false)} class="px-4 py-2 text-sm rounded-lg text-foreground-alt hover:bg-muted cursor-pointer">Garder</button>
				<button
					type="button"
					onclick={() => deletingDrinkCard && removeDrinkCard(drinkCards.indexOf(deletingDrinkCard))}
					class="px-4 py-2 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
				>
					Supprimer la carte
				</button>
			</div>
		{/if}
	</Modal>

	<Modal bind:isOpen={deleteOpen} title="Supprimer « {deleting ? menuLabel(deleting, menus.indexOf(deleting)) : ''} » ?">
		{#if deleting}
			{@const used = servicesOffering(deleting)}
			<p class="text-sm text-foreground-alt">
				{#if used === 0}
					Ce menu n’est proposé sur aucun repas. Ses étapes et sa note seront perdues.
				{:else}
					Ce menu est proposé sur {used} repas : {mealsOffering(deleting)}. Ces repas resteront sans menu, et ses étapes et sa note seront perdues.
				{/if}
			</p>
			<div class="flex justify-end gap-2 pt-6">
				<button type="button" onclick={() => (deleteOpen = false)} class="px-4 py-2 text-sm rounded-lg text-foreground-alt hover:bg-muted cursor-pointer">Garder</button>
				<button
					type="button"
					onclick={() => deleting && removeMenu(menus.indexOf(deleting))}
					class="px-4 py-2 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
				>
					Supprimer le menu
				</button>
			</div>
		{/if}
	</Modal>

	<Modal
		bind:isOpen={depositOpen}
		title="Acompte"
		description="Ce que le client règle en ligne à la réservation ; le reste est à régler sur place. L’acompte est calculé sur le prix après code promo et ne dépasse jamais ce prix."
	>
		<fieldset class="flex flex-wrap gap-x-6">
			<legend class="sr-only">Unité de l’acompte</legend>
			<label class="flex min-h-11 items-center gap-2 text-sm text-foreground cursor-pointer">
				<input type="radio" name="deposit-unit" value="percent" bind:group={deposit.unit} class="size-4" />
				% du prix
			</label>
			<label class="flex min-h-11 items-center gap-2 text-sm text-foreground cursor-pointer">
				<input type="radio" name="deposit-unit" value="fixed" bind:group={deposit.unit} class="size-4" />
				{getCurrencySymbol(currency, 'fr-FR')} par personne
			</label>
		</fieldset>
		<div class="mt-2 max-w-[16rem]">
			{#if deposit.unit === 'percent'}
				<label for="deposit-percent" class={LABEL_CLASS}>Acompte en % du prix, de 1 à 99</label>
				<input
					id="deposit-percent"
					type="number"
					inputmode="numeric"
					min="1"
					max="99"
					step="1"
					bind:value={deposit.percent}
					aria-invalid={!depositRule ? 'true' : undefined}
					aria-describedby="{uid}-percent-refusal"
					class={INPUT_CLASS}
				/>
				<!-- Its place is kept from the start: a refusal moves nothing. -->
				<p id="{uid}-percent-refusal" aria-live="polite" class="min-h-9 pt-1 text-xs leading-4 text-red-700 dark:text-red-300">
					{depositRule ? '' : 'Écrivez un nombre entier de 1 à 99.'}
				</p>
			{:else}
				<label for="deposit-fixed" class={LABEL_CLASS}>Acompte en {getCurrencySymbol(currency, 'fr-FR')} par personne</label>
				<AmountField
					id="deposit-fixed"
					bind:value={deposit.fixed}
					min={0.01}
					max={MAX_FIXED_DEPOSIT / 100}
					{currency}
					aria-invalid={!depositRule ? 'true' : undefined}
					hint="Jamais plus que le prix du repas."
					class={INPUT_CLASS}
				/>
			{/if}
		</div>
		{#if depositExamples.length > 0}
			<div class="mt-4 border-t border-border-card pt-3 {depositRule ? '' : 'invisible'}" aria-live="polite">
				<p class="text-sm text-foreground mb-2">{depositSummary}</p>
				<p class="text-xs font-medium text-foreground-alt mb-1">Pour une personne</p>
				{#each depositExamples as example (example.kind)}
					<p class="text-sm text-foreground tabular-nums">{example.text}</p>
				{/each}
			</div>
		{/if}
		<div class="flex justify-end pt-4">{@render done(() => (depositOpen = false))}</div>
	</Modal>

	<Modal
		bind:isOpen={payingOpen}
		title="Comment vos clients paient-ils ?"
		description={currencyLocked ? 'Les réservations déjà faites ne changent pas.' : undefined}
	>
		<PaymentWayChoices
			current={deposit.way}
			onpick={(way) => {
				deposit.way = way;
				payingOpen = false;
			}}
		/>
		<div class="flex justify-end pt-4">
			<button
				type="button"
				onclick={() => (payingOpen = false)}
				class="min-h-11 rounded-lg border border-border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
			>
				Annuler
			</button>
		</div>
	</Modal>

	<Modal
		bind:isOpen={refundOpen}
		wide
		title="Politique de remboursement"
		description="Ce que le client récupère de son {deposit.way === 'online' ? 'paiement' : 'acompte'} s’il annule, présenté avant de payer et sur son billet. Si Germinal annule une séance ou l’événement, {deposit.way === 'online' ? 'le paiement' : 'l’acompte'} est toujours intégralement remboursé."
	>
		<div class="space-y-4">
			<fieldset class="space-y-3">
				<legend class="sr-only">Type de politique</legend>
				<label class="flex items-start gap-3 text-sm text-foreground">
					<input type="radio" name="refund-type" value="rules" bind:group={refund.type} class="mt-0.5 size-4" />
					<span>
						Selon des paliers
						<span class="block text-xs text-muted-foreground">
							Le remboursement dépend du délai restant avant la séance ; il sera proposé automatiquement à
							l’annulation.
						</span>
					</span>
				</label>
				<label class="flex items-start gap-3 text-sm text-foreground">
					<input type="radio" name="refund-type" value="manual" bind:group={refund.type} class="mt-0.5 size-4" />
					<span>
						Texte libre
						<span class="block text-xs text-muted-foreground">
							Vous rédigez les conditions ; chaque remboursement est décidé au cas par cas.
						</span>
					</span>
				</label>
			</fieldset>

			{#if refund.type === 'rules'}
				<div class="space-y-3">
					<div class="flex flex-wrap gap-2" role="group" aria-label="Préréglages">
						{#each REFUND_PRESETS as preset (preset.label)}
							<button
								type="button"
								onclick={() => applyRefundPreset(preset.tiers)}
								aria-pressed={isPreset(preset.tiers)}
								class="px-3 py-1.5 text-xs rounded-lg border border-border-input text-foreground-alt hover:bg-muted aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:border-foreground"
							>
								{preset.label}
							</button>
						{/each}
					</div>

					<div class="space-y-2">
						<p class="text-xs text-muted-foreground">
							Chaque palier s’applique si le client annule au moins ce délai avant la séance (délai exact
							inclus). Plus près de la séance que le dernier palier, rien n’est remboursé.
						</p>
						{#each refund.tiers as tier, index (tier.key)}
							<div class="flex flex-wrap items-end gap-2">
								<div class="w-24">
									<label for="refund-tier-{tier.key}-amount" class={LABEL_CLASS}>Jusqu’à</label>
									<input
										id="refund-tier-{tier.key}-amount"
										type="number"
										inputmode="numeric"
										min="0"
										step="1"
										bind:value={tier.amount}
										aria-invalid={!refundTiers ? 'true' : undefined}
										class={INPUT_CLASS}
									/>
								</div>
								<div class="w-28">
									<label for="refund-tier-{tier.key}-unit" class={LABEL_CLASS}>Unité</label>
									<select id="refund-tier-{tier.key}-unit" bind:value={tier.unit} class={INPUT_CLASS}>
										<option value="hours">heures</option>
										<option value="days">jours</option>
									</select>
								</div>
								<span class="pb-2 text-sm text-muted-foreground">avant la séance :</span>
								<div class="w-24">
									<label for="refund-tier-{tier.key}-percent" class={LABEL_CLASS}>Remboursé</label>
									<div class="flex items-center gap-1">
										<input
											id="refund-tier-{tier.key}-percent"
											type="number"
											inputmode="numeric"
											min="0"
											max="100"
											step="1"
											bind:value={tier.percent}
											aria-invalid={!refundTiers ? 'true' : undefined}
											class={INPUT_CLASS}
										/>
										<span class="text-sm text-muted-foreground">%</span>
									</div>
								</div>
								<button
									type="button"
									onclick={() => removeRefundTier(index)}
									disabled={refund.tiers.length === 1}
									aria-label="Supprimer ce palier"
									title={refund.tiers.length === 1 ? 'Il faut au moins un palier.' : 'Supprimer ce palier'}
									class="mb-0.5 inline-flex items-center justify-center size-8 rounded-md text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 disabled:text-muted-foreground disabled:hover:bg-transparent disabled:cursor-not-allowed"
								>
									<Trash2 size={16} />
								</button>
							</div>
						{/each}
						<button
							id="refund-add-tier"
							type="button"
							onclick={addRefundTier}
							disabled={refund.tiers.length >= MAX_TIERS}
							class="inline-flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg border border-border-input text-foreground-alt hover:bg-muted disabled:opacity-50"
						>
							<Plus size={16} />
							Ajouter un palier
						</button>
					</div>
				</div>
			{:else}
				<div class="space-y-3">
					<div>
						<label for="refund-textFr" class={LABEL_CLASS}>Conditions</label>
						<textarea
							id="refund-textFr"
							rows="3"
							maxlength={MAX_REFUND_POLICY_TEXT}
							bind:value={refund.textFr}
							placeholder="Les remboursements sont étudiés au cas par cas — contactez-nous."
							class="{INPUT_CLASS} resize-y"
						></textarea>
					</div>
					<EnglishVersion>
						<div>
							<label for="refund-textEn" class={LABEL_CLASS}>Conditions (anglais)</label>
							<textarea
								id="refund-textEn"
								rows="3"
								maxlength={MAX_REFUND_POLICY_TEXT}
								bind:value={refund.textEn}
								placeholder="Refunds are handled case by case — contact us."
								class="{INPUT_CLASS} resize-y"
							></textarea>
						</div>
					</EnglishVersion>
					<p class="text-xs text-muted-foreground">
						Si une langue est vide, l’autre est affichée ; si les deux sont vides, rien n’est affiché aux clients.
					</p>
				</div>
			{/if}

			<div class="border-t border-border-card pt-3" aria-live="polite">
				<p class="text-xs font-medium text-foreground-alt mb-1">Ce que verront les clients</p>
				{#if !refundPreview}
					<p class="text-sm text-amber-700 dark:text-amber-300">Complétez les paliers pour voir l’aperçu.</p>
				{:else if !refundPreview.fr && !refundPreview.en}
					<p class="text-sm text-muted-foreground">Rien ne sera affiché.</p>
				{:else}
					<p class="text-sm text-foreground">{refundPreview.fr}</p>
					<p class="text-sm text-muted-foreground mt-1"><span class="text-xs">EN · </span>{refundPreview.en}</p>
				{/if}
			</div>
		</div>
		<div class="flex justify-end pt-4">{@render done(() => (refundOpen = false))}</div>
	</Modal>

	{#if servicesList}
	<section class="bg-background rounded-lg border border-border-card" aria-labelledby="service-prices-title">
		<header class="p-4 lg:p-6 border-b border-border-card">
			<h2 id="service-prices-title" class="text-lg font-semibold text-foreground">Menu et prix par repas</h2>
			<p class="text-sm text-muted-foreground">
				Toutes les séances d’un repas sont réservées à son prix, par personne. Saisissez 0 pour un repas
				gratuit ; tant que le prix est vide, ses séances ne peuvent pas être réservées.
			</p>
		</header>

		{#if services.length === 0}
			<div class="px-4 lg:px-6 py-8 text-center">
				<CalendarDays size={32} class="mx-auto mb-3 text-muted-foreground" />
				<p class="text-sm text-muted-foreground">
					Aucun repas pour le moment : choisissez d’abord les jours et les repas dans l’onglet
					« {daysTabName} ».
				</p>
			</div>
		{:else}
			<div class="divide-y divide-border-card">
				{#each services as service (service.serviceId)}
					{@const blank = isBlank(service.price)}
					{@const seatingCount = seatingCountOf?.(service.serviceId) ?? service.seatingCount}
					<div class="px-4 lg:px-6 py-4 space-y-3">
						<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_minmax(12rem,1fr)_10rem] lg:items-start">
							<div class="sm:col-span-2 lg:col-span-1 lg:pt-5">
								<p class="text-sm font-medium text-foreground">{MEAL_LABEL[service.kind]}</p>
								<p class="text-xs text-muted-foreground first-letter:uppercase">
									{dayLabel(service.date)} · {seatingCount} séance{seatingCount > 1 ? 's' : ''}
								</p>
							</div>
							<div>
								<label for="service-{service.serviceId}-menu" class={LABEL_CLASS}>Menu</label>
								<select id="service-{service.serviceId}-menu" bind:value={service.menuKey} class={INPUT_CLASS}>
									<option value="">Aucun menu</option>
									{#each menus as menu, index (menu.key)}
										<option value={menu.key}>{menuLabel(menu, index)}</option>
									{/each}
								</select>
							</div>
							<div>
								<label for="service-{service.serviceId}-drinks" class={LABEL_CLASS}>Boissons</label>
								<select id="service-{service.serviceId}-drinks" bind:value={service.drinkCardKey} class={INPUT_CLASS}>
									<option value="">Aucune carte</option>
									{#each drinkCards as card, index (card.key)}
										<option value={card.key}>{drinkCardLabel(card, index)}</option>
									{/each}
								</select>
							</div>
							<div>
								<label for="service-{service.serviceId}-price" class={LABEL_CLASS}>
									Prix par personne, {currency} {blank ? '(non défini)' : service.price === 0 ? '(gratuit)' : ''}
								</label>
								<AmountField
									id="service-{service.serviceId}-price"
									bind:value={service.price}
									aria-invalid={!blank && !isValidPrice(service.price) ? 'true' : undefined}
									class={INPUT_CLASS}
								/>
							</div>
						</div>

						{#if depositPreview(service)}
							<p class="text-xs text-muted-foreground" aria-live="polite">{depositPreview(service)}</p>
						{/if}

						{#if blank && seatingCount > 0}
							<p class="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
								<AlertTriangle size={14} class="shrink-0" />
								Prix non défini : les séances de ce repas ne peuvent pas être réservées.
							</p>
						{/if}

						{#if service.legacySeatings.length > 0}
							<div class="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 px-3 py-2 space-y-2">
								<p class="text-xs text-amber-800 dark:text-amber-300">
									{service.legacySeatings.length > 1 ? 'Ces séances ont gardé' : 'Cette séance a gardé'} le tarif
									qu’elle{service.legacySeatings.length > 1 ? 's avaient' : ' avait'} avant la mise en place des
									prix par repas :
									{service.legacySeatings
										.map((seating) => `${clockText(seating.start)} (${formatCurrency(seating.priceAmount, seating.currency, 'fr-FR')})`)
										.join(', ')}.
								</p>
								<label class="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
									<input type="checkbox" bind:checked={service.clearLegacyPrices} class="size-4" />
									Appliquer le prix du repas à {service.legacySeatings.length > 1 ? 'ces séances' : 'cette séance'}
								</label>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</section>
	{/if}
</div>

{#snippet done(close: () => void)}
	<button
		type="button"
		onclick={close}
		class="px-4 py-2 text-sm font-medium rounded-lg bg-foreground text-background hover:opacity-90 cursor-pointer"
	>
		Terminé
	</button>
{/snippet}
