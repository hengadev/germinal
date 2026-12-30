<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	// The Event editor (ADR 0008, issue 036): one tabbed screen, always on a
	// saved Event — « Nouvel événement » creates the Draft first (ADR 0010).
	// Each tab saves through the save controller (issue 016): a Draft's by
	// itself, a published Event's all at once, on confirmation (issue 020).
	// All panels stay mounted (just hidden) so what is typed survives
	// switching tabs, and the open tab lives in the address hash (issue
	// 011), so reloading or following a link lands where the Admin left off.
	import { ChevronRight, Copy, Eye, X } from '@lucide/svelte';
	import { cn } from '#lib/utils/design-system.ts';
	import SignIn from '#lib/components/admin/SignIn.svelte';
	import { toastProblem } from '#lib/utils/sending.svelte.ts';
	import { clearFieldErrors } from '#lib/utils/editor-field-errors.ts';
	import { eventCompleteness, EVENT_EDITOR_TABS, portfolioOnlyWarnings, type EventWarning } from '#lib/utils/event-warnings.ts';
	import { isPortfolioOnly } from '#lib/utils/event-access.ts';
	import { projectPhotosOf } from '#lib/utils/event-photos.ts';
	import { differsOnlyByHash, tabIndexFromHash } from '#lib/utils/editor-tab.ts';
	import { liveEditorWarnings, type UnsavedEditorValues } from '#lib/utils/event-warnings-live.ts';
	import type { EventStaffWithUser } from '#lib/server/services/event-staff.ts';
	import type { MediaAltText } from '#lib/utils/media-alt.ts';
	import { getToastContext, setQuietableToastContext } from '#lib/components/toast/state.svelte.ts';
	import { raisesToasts } from '#lib/components/toast/bars.svelte.ts';
	import type { ActionData, PageData } from './$types';
	import { finishSaveBatch, startSaveBatch, type EditorEvent } from './editor-forms';
	import { openTab, readOpenTabFromAddress } from './editor-tab.svelte';
	import { beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { mediaSending } from '#lib/utils/media-sending.svelte.ts';
	import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
	import { createLeaveGuard } from '#lib/utils/leave-guard.svelte.ts';
	import { Popover } from 'bits-ui';
	import DuplicateEventDialog from '#lib/components/admin/DuplicateEventDialog.svelte';
	import { servedKinds } from '#lib/utils/schedule-pattern.ts';
	import { confirmedAt, confirmedByDay, confirmedToCome, movedSeatings } from '#lib/utils/reservations-to-come.ts';
	import { flushSync, onMount, tick, untrack } from 'svelte';
	import NewVersion from '#lib/components/NewVersion.svelte';
	import { isReloading, newVersion, reloadForNewVersion } from '#lib/pwa/new-version.svelte.ts';
	import { EditorSaveController, formatSavedAgo, type EditorSaveSnapshot, type SaveOutcome } from '#lib/utils/editor-save.ts';
	import { EDITOR_OWN_CHANGE_EVENT, EDITOR_SAVE_EVENT, formTab, type FormTab, type OwnChange } from '#lib/utils/editor-save-form.ts';
	import { followsTab } from '#lib/utils/tab-strip.svelte.ts';
	import { samePrices } from '#lib/utils/editor-refresh.ts';
	import { readPage } from '#lib/utils/read-page.ts';
	import { changedElsewhere, discardConsequence, heldNotice, modifiedTabs, modifiedTabsLabel, movedNotice, saveAllReport, saveAllToast, saveConsequence, tabOfUnit, type UnsavedTab } from '#lib/utils/editor-held.ts';
	import { setEnglishAuto } from '#lib/components/admin/EnglishVersion.svelte';

	import Essentiel from './Essentiel.svelte';
	import Publication from './Publication.svelte';
	import Lieu from './Lieu.svelte';
	import Seatings from './Seatings.svelte';
	import Pricing from './Pricing.svelte';
	import Programme from './Programme.svelte';
	import Photos from './Photos.svelte';
	import PracticalInfo from './PracticalInfo.svelte';
	import AfterEvent from './AfterEvent.svelte';
	import Bilan from './Bilan.svelte';
	import Portfolio from './Portfolio.svelte';
	import Team from './Team.svelte';
	import Brief from './Brief.svelte';
	import Tasks from './Tasks.svelte';
	import PastNotes from './PastNotes.svelte';
	import Reservations from './Reservations.svelte';
	import PromoCodes from './PromoCodes.svelte';

	let { data, form = null }: { data: PageData; form?: ActionData } = $props();

	const toast = getToastContext();
	// The tabs' own toasts, quieted while a published Event's held edits
	// are saved all at once: that save is reported in one toast (issue 020).
	let savingAll = $state(false);
	setQuietableToastContext(() => savingAll);
	// Whether each tab's « Version anglaise » is generated or typed by hand.
	setEnglishAuto(() => data.englishAuto ?? false);

	// Toasts for the operational tabs, whose forms update `form`.
	$effect(() => {
		if (form?.success) {
			toast.success(form.success || 'Modifications enregistrées');
		}
	});
	$effect(() => {
		if (form?.error) {
			toast.error('Erreur', form.error);
		}
	});

	const event = $derived(data.event as EditorEvent);

	// Who works on the Event: « Staff » loads and changes the list, « Tâches » offers it.
	let eventStaff = $state<EventStaffWithUser[]>([]);

	// The Event tabs, shared with Draft completeness (issue 013).
	const EDITOR_TABS = EVENT_EDITOR_TABS;
	// Its team, tasks, Reservations and Promo Codes.
	const OPERATIONAL_TABS = [
		{ id: 'team', title: 'Staff' },
		{ id: 'brief', title: 'Brief' },
		{ id: 'tasks', title: 'Tâches' },
		{ id: 'reservations', title: 'Réservations' },
		{ id: 'bilan', title: 'Bilan' },
		{ id: 'promotions', title: 'Promotions' },
	];
	// « Portfolio » comes last: it is filled in after the Event.
	//
	// A Portfolio-only Event (issue 078) — past, and never a Reservation, or
	// created as « Il a déjà eu lieu » — has three tabs of its own: its texts,
	// its Days with their Menus, and its photos.
	// The other tabs are not even mounted, so they are never
	// saved or marked modified, and their saved data is left untouched.
	// Decided once, as the editor opens: a date typed there never swaps the
	// tabs under the Admin's hands.
	const portfolioOnly = untrack(() =>
		isPortfolioOnly(
			{
				lastSeatingStart: data.lastSeatingStart ?? null,
				hasReservations: data.hasReservations ?? false,
				alreadyHeld: 'alreadyHeld' in data.event && data.event.alreadyHeld,
			},
			new Date()
		)
	);
	// What those tabs hold, in the order it is saved.
	const PAST_PARTS = [
		{ id: 'essentiel', title: 'Titre' },
		{ id: 'lieu', title: 'Lieu' },
		{ id: 'dates-seances', title: 'Dates' },
		{ id: 'tarifs', title: 'Menus' },
		{ id: 'programme', title: 'Générique' },
		{ id: 'notes', title: 'Notes internes' },
		{ id: 'portfolio', title: 'Photos et récap' },
	];
	const tabs = portfolioOnly
		? PAST_PARTS
		: [
				...EDITOR_TABS.filter((tab) => tab.id !== 'portfolio'),
				...OPERATIONAL_TABS,
				...EDITOR_TABS.filter((tab) => tab.id === 'portfolio'),
			];

	// The tabs on screen. Those of a past Event each hold several parts, and
	// an address or a missing point may name a part: it opens the tab it is in.
	const PAST_TABS = [
		{ id: 'textes', title: 'Textes', parts: ['essentiel', 'lieu', 'programme', 'recap', 'notes'] },
		{ id: 'dates', title: 'Dates et menus', parts: ['dates-seances', 'tarifs'] },
		{ id: 'photos', title: 'Photos', parts: ['portfolio'] },
	];
	const strip = portfolioOnly ? PAST_TABS : tabs.map((tab) => ({ ...tab, parts: [tab.id] }));

	// Base classes of bits-components/TabsList + TabsTrigger, with the editor's overrides.
	// Pills, 44 px high at least. The three tabs of a past Event share the width of a phone, and
	// are in the letters of the titles on a computer; the others slide.
	const TAB_LIST_CLASS = cn('flex w-max items-center gap-1', portfolioOnly && 'max-md:w-full');
	const TAB_TRIGGER_CLASS = cn(
		'inline-flex h-11 items-center justify-center whitespace-nowrap rounded-full px-4 text-base text-foreground-alt transition-colors cursor-pointer',
		'hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground',
		'data-[state=active]:bg-foreground data-[state=active]:text-background',
		portfolioOnly && 'max-md:flex-auto max-md:px-2 lg:h-13 lg:px-6 lg:font-serif lg:text-[1.4rem]'
	);

	// The open tab lives in the page address (issue 011): the hash names
	// the tab ('#tarifs' opens « Menus & tarifs »); an unknown or missing
	// hash opens Essentiel.
	const activeTab = $derived(tabIndexFromHash(openTab.hash, strip));
	let tabEls: HTMLButtonElement[] = $state([]);

	// Follow the address hash in: when the editor opens, when the app moves
	// to another address of the same Event (another Event gets an editor of
	// its own, see +page.svelte), and when the hash changes from outside the
	// editor (the address bar, a link). Opening a tab (below) writes the
	// hash; it never comes through here.
	$effect(() => {
		void page.url;
		readOpenTabFromAddress();
	});
	$effect(() => {
		const followAddress = () => readOpenTabFromAddress();
		window.addEventListener('hashchange', followAddress);
		return () => window.removeEventListener('hashchange', followAddress);
	});

	// Arrow keys / Home / End move between tabs (WAI-ARIA tabs pattern)
	function handleTabKeydown(keyEvent: KeyboardEvent) {
		const last = strip.length - 1;
		const target =
			keyEvent.key === 'ArrowRight' ? (activeTab === last ? 0 : activeTab + 1)
			: keyEvent.key === 'ArrowLeft' ? (activeTab === 0 ? last : activeTab - 1)
			: keyEvent.key === 'Home' ? 0
			: keyEvent.key === 'End' ? last
			: null;
		if (target === null) return;
		keyEvent.preventDefault();
		selectTab(strip[target].id);
		tabEls[target]?.focus();
	}

	const panelIndex = (id: string) => strip.findIndex((tab) => tab.id === id || tab.parts.includes(id));

	// Opening a tab — a click, the arrow keys, an « À vérifier » item —
	// replaces the address hash: no navigation, no new history entry, no
	// load re-run. Only the hash moves, so the leave guard never sees it.
	function selectTab(id: string) {
		const tab = strip[panelIndex(id)];
		if (!tab) return; // not one of this editor's tabs
		openTab.hash = `#${tab.id}`;
		goto(`#${tab.id}`, { shallow: true, replace: true });
		if (tab.id !== id) void tick().then(() => document.getElementById(`panel-${id}`)?.scrollIntoView({ block: 'nearest' }));
	}

	// The Time Zone picked in Lieu; the Seatings follow the saved zone.
	let timeZone = $state(data.event.timeZone);

	let rootEl: HTMLElement | undefined = $state();

	// « À vérifier » (issue 038, ADR 0008): what is missing for publishing;
	// the list stays visible once the Event is published. It follows what is
	// typed (issue 021, ADR 0010): the saved page data with each tab's
	// current values laid over it, read live off the tabs — so a tab back to
	// its saved values (held edits discarded) brings its items back.
	// Alt texts are saved per image as soon as they are typed in « Visuels »
	// (issue 043), without reloading the page data: the list follows them.
	let altOverrides: Record<string, MediaAltText> = $state({});
	function handleAltChange(mediaId: string, alt: MediaAltText) {
		altOverrides[mediaId] = alt;
	}
	let essentielTab: ReturnType<typeof Essentiel> | undefined = $state();
	let lieuTab: ReturnType<typeof Lieu> | undefined = $state();
	let seatingsTab: ReturnType<typeof Seatings> | undefined = $state();
	let pricingTab: ReturnType<typeof Pricing> | undefined = $state();
	let visualsTab: ReturnType<typeof Photos> | undefined = $state();
	let portfolioTab: ReturnType<typeof Portfolio> | undefined = $state();
	/** The Recap, when it is apart from the photos (the page of a past Event). */
	let recapPart: ReturnType<typeof Portfolio> | undefined = $state();
	let notesPart: ReturnType<typeof PastNotes> | undefined = $state();
	let programmeTab: ReturnType<typeof Programme> | undefined = $state();
	let practicalTab: ReturnType<typeof PracticalInfo> | undefined = $state();
	let afterEventTab: ReturnType<typeof AfterEvent> | undefined = $state();
	let briefTab: ReturnType<typeof Brief> | undefined = $state();
	let teamTab: ReturnType<typeof Team> | undefined = $state();
	let tasksTab: ReturnType<typeof Tasks> | undefined = $state();
	const portfolioValues = $derived.by(() => {
		const values = portfolioTab?.warningValues();
		const recap = recapPart?.warningValues();
		return values && recap ? { ...values, recapFr: recap.recapFr, recapEn: recap.recapEn } : values;
	});
	const unsavedValues: UnsavedEditorValues = $derived({
		essentiel: essentielTab?.warningValues(),
		lieu: lieuTab?.warningValues(),
		seatings: seatingsTab?.warningValues(),
		pricing: pricingTab?.warningValues(),
		programme: programmeTab?.warningValues(),
		visuels: visualsTab?.warningValues(),
		portfolio: portfolioValues,
	});
	const liveWarnings = $derived(
		liveEditorWarnings(
			{ event: data.event, schedule: data.schedule ?? [], pricing: data.pricing ?? { services: [] } },
			unsavedValues,
			altOverrides
		)
	);
	const publishingWarnings = $derived(
		data.schedule && data.pricing ? liveWarnings.publishing : ([] as EventWarning[])
	);
	// The Portfolio list (issue 045): the Recap, Event Photos, their cover
	// and alt text. Always shown in « Portfolio »; joins « À vérifier » once
	// the Event is in the Portfolio. Warnings only, like publishing's.
	const portfolioWarnings = $derived(liveWarnings.portfolio);
	// A Portfolio-only Event shows only what its project page reads
	// (issue 079), its Recap and photos included: « À vérifier » and the leave-Brouillon
	// confirmation all use this filtered list.
	const warnings = $derived(
		portfolioOnly
			? portfolioOnlyWarnings([...publishingWarnings, ...portfolioWarnings])
			: event.isPortfolio
				? [...publishingWarnings, ...portfolioWarnings]
				: publishingWarnings
	);
	let warningsOpen = $state(false);
	/** The « À vérifier » item being gone to, once the list has closed. */
	let goingTo: EventWarning | null = null;

	// The Recap of a past Event is in « Textes », apart from the photos it is kept with.
	const partOfWarning = (warning: EventWarning) =>
		portfolioOnly && warning.code.startsWith('missing-recap') ? 'recap' : warning.tab;
	const partOfUnit = (unitId: string) => (portfolioOnly && unitId === 'portfolio:recap' ? 'recap' : tabOfUnit(unitId));

	/** Open an item's tab and, where it names one, its field. */
	async function goToWarning(warning: EventWarning) {
		selectTab(partOfWarning(warning));
		if (!warning.field) return;
		await tick();
		if (warning.tab === 'tarifs') pricingTab?.reveal(warning.field);
		else if (warning.tab === 'programme') programmeTab?.reveal(warning.field);
	}

	// What is missing, per tab (issue 013's grouping): each tab label marks
	// its own (issue 021) — Portfolio's only for a Portfolio Event, as above.
	const missingByTab = $derived(
		new Map(
			eventCompleteness(warnings, {
				isPortfolio: event.isPortfolio === true,
				portfolioOnly
			}).tabs.map((tab) => [tab.tab as string, tab.warnings.length])
		)
	);

	// Save controller (issue 016, ADR 0010): each form of the Event's own
	// tabs, and the Brief's, is a unit it saves — the other operational tabs
	// keep their own actions.
	// It gives the header its save status, the tab labels their « modifié »
	// mark and the leave guard its answer. On a Draft, every tab saves
	// itself (issues 018, 019) and loses its save button — Seatings and
	// pricing as whole tabs, once valid, pricing after Seatings. A
	// published Event holds every edit: no save buttons, one bar to save
	// them all or discard them (issue 020).
	const modeOf = (visibility: string) => (visibility === 'draft' ? 'draft' : 'published');
	const AUTOSAVED_TABS: ReadonlySet<string> = new Set(['essentiel', 'lieu', 'dates-seances', 'tarifs', 'programme', 'visuels', 'pratique', 'portfolio', 'brief', 'notes']);
	// Pricing refers to Services « Dates & séances » saves: its save waits,
	// and it follows the meals picked there.
	const SAVED_AFTER: Record<string, string[]> = { tarifs: ['dates-seances'] };
	const autosaved = (tabId: string) => modeOf(event.visibility) === 'draft' && AUTOSAVED_TABS.has(tabId);
	// The last change of the Event that the page data shows. A save sends the
	// one its tab was filled from: a published Event changed since then, on
	// another screen, is not saved over without a question.
	const lastChange = $derived(data.event.updatedAt ? new Date(data.event.updatedAt).toISOString() : null);
	const saves = new EditorSaveController({ shown: untrack(() => lastChange) });
	let saveState: EditorSaveSnapshot = $state(saves.snapshot());
	// A published Event holds its edits; the mode follows its Visibility.
	$effect(() => saves.setMode(modeOf(event.visibility)));
	$effect(() => {
		const unsubscribe = saves.subscribe((snapshot) => (saveState = snapshot));
		return () => void unsubscribe();
	});

	// Read off the Visibility, not the controller, so the page renders held
	// (no save buttons) from the start.
	const held = $derived(modeOf(event.visibility) === 'published');

	const formUnits = new Map<HTMLFormElement, { id: string; tab: FormTab }>();
	// Putting each unit back as saved, when its changes are dropped. A tab with
	// several forms (« Portfolio ») has a unit per form.
	const restorers: Record<string, () => void> = {
		essentiel: () => essentielTab?.restore(),
		lieu: () => lieuTab?.restore(),
		'dates-seances': () => seatingsTab?.restore(),
		tarifs: () => {
			pricingTab?.restore();
			if (portfolioOnly) seatingsTab?.reinfer();
		},
		notes: () => notesPart?.restore(),
		programme: () => programmeTab?.restore(),
		visuels: () => visualsTab?.restore(),
		pratique: () => practicalTab?.restore(),
		'apres-evenement': () => afterEventTab?.restore(),
		brief: () => briefTab?.restore(),
		'portfolio:recap': () => (recapPart ?? portfolioTab)?.restoreRecap(),
		'portfolio:event-photos': () => portfolioTab?.restorePhotos(),
	};

	onMount(() => {
		const root = rootEl;
		if (!root) return;
		// In tab order: « Dates & séances » saves before « Menus & tarifs ».
		for (const { id } of tabs) {
			// A form marked `data-editor-skip` (« Publication », ADR 0010) saves
			// on its own: never a unit, so its changes and its submit pass by.
			const forms = [...root.querySelectorAll<HTMLFormElement>(`[data-editor-tab="${id}"] form:not([data-editor-skip])`)];
			forms.forEach((form, i) => {
				const unitId = forms.length > 1 ? `${id}:${form.dataset.editorForm ?? i}` : id;
				const tab = formTab(form);
				formUnits.set(form, { id: unitId, tab });
				saves.register(
					unitId,
					{
						serialize: tab.serialize,
						submit: tab.submit,
						restore: () => restorers[unitId]?.(),
						same: id === 'tarifs' ? samePrices : undefined,
					},
					{ autosave: AUTOSAVED_TABS.has(id), after: SAVED_AFTER[id] }
				);
			});
		}
		// Changes no input event reports (an upload landing) show in the DOM.
		let frame = 0;
		const observer = new MutationObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => saves.refresh());
		});
		observer.observe(root, { childList: true, subtree: true });
		const clock = setInterval(() => (now = Date.now()), 30_000);
		// Hiding or closing the page saves what waits for its idle time.
		const flushHidden = () => {
			if (document.visibilityState !== 'hidden') return void comeBack();
			writeTypedTime();
			saves.flush();
		};
		document.addEventListener('visibilitychange', flushHidden);
		const ownChange = (domEvent: Event) => {
			const { from, to, saved } = (domEvent as CustomEvent<OwnChange>).detail;
			saves.ownChange(from, to, saved ? unitOf(domEvent.target)?.id : undefined);
		};
		const saveAnswered = (domEvent: Event) => {
			const outcome = (domEvent as CustomEvent<SaveOutcome>).detail;
			const unit = unitOf(domEvent.target);
			if (unit && !outcome.ok && outcome.changedAt) askReplace(tabOfUnit(unit.id), outcome.changedAt);
		};
		root.addEventListener(EDITOR_OWN_CHANGE_EVENT, ownChange);
		root.addEventListener(EDITOR_SAVE_EVENT, saveAnswered);
		// Closing or reloading the page leaves too: a beacon goes out once
		// nothing is still being saved — an in-flight save may not have
		// landed, and the sweep job catches whatever a lost beacon leaves.
		// In-app moves are handled in `beforeNavigate`, which waits for the
		// deletion so the page behind never shows the empty Draft.
		const pageLeaving = () => {
			// Loaded again for a new version, the Event is not left: it is kept.
			if (!saves.isDirty() && !mediaSending.busy && !isReloading()) sendLeaveBeacon();
		};
		document.addEventListener('pagehide', pageLeaving);
		return () => {
			document.removeEventListener('pagehide', pageLeaving);
			document.removeEventListener('visibilitychange', flushHidden);
			observer.disconnect();
			cancelAnimationFrame(frame);
			clearInterval(clock);
		};
	});

	function unitOf(target: EventTarget | null) {
		const form = target instanceof Element ? target.closest('form') : null;
		return form ? formUnits.get(form) : undefined;
	}
	// The first interaction with a form, before it changes anything.
	function touchForm(domEvent: Event) {
		const unit = unitOf(domEvent.target);
		if (unit) saves.touch(unit.id);
	}
	// Once the change has reached the form (bound values, hidden fields), so
	// once the event is over: this listener comes before the button's own,
	// and on a real click the browser runs what promises hold between the two.
	function changeForm(domEvent: Event) {
		const unit = unitOf(domEvent.target);
		if (unit) setTimeout(() => void tick().then(() => saves.changed(unit.id)));
	}
	function blurForm(domEvent: Event) {
		const unit = unitOf(domEvent.target);
		// A field may write its value as it is left (a Seating's time): look once it has.
		if (unit) setTimeout(() => saves.blurred(unit.id));
	}
	// A Seating's time is written as its field is left, and leaving the page is
	// leaving the field, though no browser says so.
	function writeTypedTime() {
		const field = document.activeElement;
		const unit = field instanceof HTMLInputElement && field.type === 'time' ? unitOf(field) : undefined;
		if (!unit) return;
		flushSync(() => (field as HTMLInputElement).blur());
		saves.changed(unit.id);
	}
	// A save button posts through the controller, which never runs two
	// saves of a form at once. Its own post goes through untouched.
	function submitForm(submitEvent: SubmitEvent) {
		const unit = unitOf(submitEvent.target);
		if (!unit || unit.tab.owns(submitEvent)) return;
		submitEvent.preventDefault();
		submitEvent.stopPropagation();
		// A published Event saves only through the bar, once confirmed
		// (issue 020): Enter in a field saves nothing.
		if (held) return;
		saves.touch(unit.id);
		unit.tab.setSubmitter(submitEvent.submitter);
		// Out of this submit event: the browser ignores a nested one.
		setTimeout(() => void saves.save(unit.id));
	}

	// The tabs holding no change follow what was changed on another screen.
	$effect(() => {
		void data;
		saves.show(lastChange);
		void tick().then(followOtherScreens);
	});
	function followOtherScreens() {
		if (!saves.hasOlder()) return;
		writeTypedTime();
		saves.followSaved();
	}

	// Someone comes back to the page: with nothing waiting to be saved, it shows
	// the Event as it is now. A computer just woken may have no network yet:
	// the page then stays as it is.
	async function comeBack() {
		if (savingAll || discarding || saves.isDirty()) return;
		if (await readPage()) await Promise.all([teamTab?.reload(), tasksTab?.reload(), briefTab?.reload()]);
	}

	const UNSAVED_STATES = new Set(['dirty', 'saving', 'invalid', 'failed']);
	function tabModified(parts: readonly string[]): boolean {
		return Object.entries(saveState.tabs).some(([unitId, state]) => parts.includes(partOfUnit(unitId)) && UNSAVED_STATES.has(state));
	}
	// A refused or failed save (issue 017): the tab holds changes the
	// server would not take. A failure is the more pressing of the two.
	function tabErrorOf(parts: readonly string[]): 'invalid' | 'failed' | null {
		let error: 'invalid' | 'failed' | null = null;
		for (const [unitId, state] of Object.entries(saveState.tabs)) {
			if (!parts.includes(partOfUnit(unitId))) continue;
			if (state === 'failed') return 'failed';
			if (state === 'invalid') error = 'invalid';
		}
		return error;
	}

	// A published Event's held edits (issue 020): a bar counts the modified
	// tabs; « Enregistrer » asks first, then saves them all in tab order
	// (« Dates & séances » before « Menus & tarifs »), reloads the page data
	// once and reports in one toast; « Abandonner les
	// modifications » asks too, then puts them back as saved.
	const heldTabs = $derived(held ? modifiedTabs(saveState.tabs, tabs) : []);
	// A meal picked in « Dates & séances » goes on sale at the usual price:
	// the dialog says it, as « Menus & tarifs » may never have been opened.
	const addedMeals = $derived(pricingTab?.addedMeals() ?? []);
	let confirmSaveOpen = $state(false);
	let confirmDiscardOpen = $state(false);
	let discarding = $state(false);
	// Tabs the last save of them all left unsaved, with why, while they
	// still hold their edits.
	let unsavedAfterSave: UnsavedTab[] = $state([]);
	const stillUnsaved = $derived(unsavedAfterSave.filter((tab) => heldTabs.some((heldTab) => heldTab.id === tab.id)));
	let saveAllButton: HTMLButtonElement | undefined = $state();
	// Closing the dialog without saving gives the focus back to the bar.
	let confirmWasOpen = false;
	$effect(() => {
		if (confirmSaveOpen) {
			confirmWasOpen = true;
			return;
		}
		if (confirmWasOpen && !savingAll) saveAllButton?.focus();
		confirmWasOpen = false;
	});

	// The Seatings whose hour is typed anew, and who is booked on them: the guests are told
	// nothing, so the question says how many they are.
	const moved = $derived(
		movedSeatings(seatingsTab?.warningValues().services ?? [], data.schedule ?? [])
	);
	const movedGuests = $derived(movedNotice(confirmedAt(moved, data.sessions ?? [])));

	function askSaveAll() {
		if (savingAll || discarding) return;
		confirmSaveOpen = true;
	}

	/** « Enregistrer » of the question. With hours moved, the Reservations are counted again
	 * first: a number that has changed is said, and confirmed, again. Without a network the
	 * save goes on, and says itself that it failed. */
	let counting = $state(false);
	async function confirmSave() {
		if (moved.length > 0) {
			const said = movedGuests;
			counting = true;
			const read = await readPage();
			counting = false;
			if (!confirmSaveOpen || (read && movedGuests !== said)) return;
		}
		void saveAllHeld();
	}

	// A save found the Event changed since the page was filled: nothing was
	// saved, and the Admin decides, once the saves are over.
	let outdated: { tab: string; changedAt: string } | null = $state(null);
	let outdatedOpen = $state(false);
	let askOnceSaved = false;
	function askReplace(tab: string, changedAt: string) {
		outdated = { tab, changedAt };
		askOnceSaved = savingAll;
		if (savingAll) return;
		outdatedOpen = true;
		// A Draft that saves itself, published on another screen: it is one no more.
		void refreshAll();
	}
	function replaceOutdated() {
		outdatedOpen = false;
		if (outdated) saves.replace(outdated.changedAt);
		void saveAllHeld();
	}

	async function saveAllHeld() {
		const root = rootEl;
		if (!root || savingAll) return;
		savingAll = true;
		askOnceSaved = false;
		confirmSaveOpen = false;
		startSaveBatch(root);
		let results: Awaited<ReturnType<typeof saves.saveAll>> = [];
		try {
			results = await saves.saveAll();
		} finally {
			await finishSaveBatch(
				root,
				results.some(({ outcome }) => outcome.ok),
				results.some(({ outcome }) => !outcome.ok && outcome.signIn)
			);
			savingAll = false;
		}
		const report = saveAllReport(results.filter(({ outcome }) => outcome.ok || outcome.reason !== 'outdated'), tabs);
		unsavedAfterSave = report.unsaved;
		if (askOnceSaved) {
			outdatedOpen = true;
			return;
		}
		const summary = saveAllToast(report);
		if (summary.level === 'success') toast.success(summary.title, summary.message);
		else if (summary.signIn) toastProblem(toast, { text: summary.message, signIn: true });
		else toast.error(summary.title, summary.message);
	}

	async function discardHeld() {
		if (savingAll || discarding) return;
		confirmDiscardOpen = false;
		discarding = true;
		try {
			// Uploads and photo deletions are stored at once: what is saved
			// is what the server has now.
			await refreshAll();
			saves.show(lastChange);
			saves.discardAll();
			unsavedAfterSave = [];
			// The messages of a refused save (issue 017) go with the edits
			// they were shown for: the tabs are back as saved.
			for (const form of rootEl?.querySelectorAll('form') ?? []) clearFieldErrors(form);
		} finally {
			discarding = false;
			// The button pressed is gone with the bar: the keyboard goes back to the open tab.
			await tick();
			if (document.activeElement === document.body) tabEls[activeTab]?.focus();
		}
	}

	// The header's one save status; « il y a 2 min » follows the clock.
	let now = $state(Date.now());
	const unsavedLabel = $derived(
		// Short beside « Événement passé »: on a second line, it would push the tabs down.
		portfolioOnly ? 'Non enregistré'
		: saveState.dirtyCount > 1 ? `${saveState.dirtyCount} onglets modifiés, non enregistrés`
		: 'Modifications non enregistrées'
	);
	// A published Event's bar announces its own count (issue 020).
	const saveAnnouncement = $derived(
		saveState.status === 'saving' ? 'Enregistrement…'
		: saveState.status === 'failed' ? 'Échec de l’enregistrement'
		: saveState.status === 'invalid' ? 'Non enregistré — à corriger'
		: saveState.status === 'dirty' ? (held ? '' : unsavedLabel)
		: saveState.status === 'saved' ? (event.visibility === 'draft' ? 'Enregistré · pas encore en ligne' : 'Enregistré')
		: ''
	);

	const hasSaveStatus = $derived(UNSAVED_STATES.has(saveState.status) || saveState.lastSavedAt !== null);
	/** Something is left to do before it is saved: this comes before the notice of a new version. */
	const needsSaving = $derived(saveState.status === 'failed' || saveState.status === 'invalid');

	// Unsaved-changes guard (issue 037): leaving with an edited tab asks
	// first. Switching tabs is not leaving. Only what the save controller
	// saves is guarded, not the other operational tabs.
	const guard = createLeaveGuard();

	// Leaving an empty Draft deletes it (issue 015, ADR 0010): best
	// effort, the server alone deciding emptiness — a Draft with anything
	// saved in it, and any non-Draft Event, is never deleted. It is asked
	// once per visit; the sweep job catches whatever a lost request leaves.
	let emptyDraftLeaveSent = false;
	const leaveUrl = () => `/admin/events/${data.event.id}/leave`;
	const emptyDraftLeavePending = () => event.visibility === 'draft' && !emptyDraftLeaveSent;
	// The deletion itself, awaitable: the leave guard holds the navigation
	// until the server has decided, so the page behind never shows the
	// empty Draft (issue 015).
	function deleteEmptyDraftOnLeave(): Promise<unknown> {
		if (!emptyDraftLeavePending()) return Promise.resolve();
		emptyDraftLeaveSent = true;
		return fetch(leaveUrl(), { method: 'POST', keepalive: true }).catch(() => {});
	}
	// A page being closed waits for nothing: a beacon, which survives it.
	function sendLeaveBeacon() {
		if (!emptyDraftLeavePending()) return;
		emptyDraftLeaveSent = true;
		if (!navigator.sendBeacon(leaveUrl())) void fetch(leaveUrl(), { method: 'POST', keepalive: true }).catch(() => {});
	}

	beforeNavigate((navigation) => {
		if (guard.leaving) return;
		// What a tab writes in the address, a search or a filter, leaves nothing. A Back says
		// `shallow` too when it goes to such an address, and does leave.
		if (navigation.shallow && navigation.type !== 'popstate') return;
		// A hash change (the open tab moving in the address, issue 011) is
		// not a page change: it is never guarded, and it saves nothing.
		if (differsOnlyByHash(navigation.from?.url, navigation.to?.url)) return;
		writeTypedTime();
		// A Draft's change waiting for its idle time is saved now (issue 018).
		saves.flush();
		// A photo still on its way would be lost, and an empty Draft deleted under it.
		if (mediaSending.busy) {
			if (guard.hold(navigation)) guard.ask();
			return;
		}
		if (!saves.isDirty()) {
			// An empty Draft is deleted before the page behind loads, so the
			// Events list never shows what was never filled in (issue 015).
			// Closing or reloading has no navigation to wait for: its beacon
			// fires on pagehide instead.
			if (navigation.type !== 'leave' && navigation.to && emptyDraftLeavePending()) {
				guard.hold(navigation);
				void deleteEmptyDraftOnLeave().finally(() => guard.leave());
			}
			return;
		}
		if (!guard.hold(navigation)) return;
		// Only saves on their way: leave once they are through, or ask if
		// one of them fails. An empty Draft left once its saves are through
		// is deleted first, as in the clean path above (issue 015).
		if (Object.values(saves.snapshot().tabs).every((state) => !UNSAVED_STATES.has(state) || state === 'saving')) {
			void saves.idle().then(() => {
				if (saves.isDirty()) guard.ask();
				else void deleteEmptyDraftOnLeave().finally(() => guard.leave());
			});
			return;
		}
		guard.ask();
	});

	// « Dupliquer » (issue 046): the copy's Days are asked first, each
	// pre-ticked with the meals this Event serves.
	let duplicateDialogOpen = $state(false);
	const duplicateKinds = $derived(servedKinds(data.schedule ?? []));

	// « Publication »: its menu also opens from under the title and from « À vérifier ».
	let publication: ReturnType<typeof Publication> | undefined = $state();
	let publicationOpen = $state(false);
	let publishAfterList = false;
	const bookedDays = $derived(confirmedByDay(data.schedule ?? [], data.sessions ?? []));

	const headerTitle = $derived(event.titleFr || event.titleEn || 'Sans titre');
	const photos = $derived(projectPhotosOf(event.media));
	/** Beside the title on a computer: the photo that opens its page of the site. */
	const cover = $derived(photos.find((photo) => photo.isCover) ?? photos[0] ?? null);
</script>

<svelte:head>
	<title>{headerTitle} · Germinal Admin</title>
</svelte:head>

<div
	bind:this={rootEl}
	data-editor-root
	data-editor-held={held ? '' : undefined}
	onfocusincapture={touchForm}
	onpointerdowncapture={touchForm}
	onkeydowncapture={touchForm}
	onbeforeinputcapture={touchForm}
	onkeyupcapture={changeForm}
	ondragentercapture={touchForm}
	oninputcapture={(domEvent) => (touchForm(domEvent), changeForm(domEvent))}
	onchangecapture={(domEvent) => (touchForm(domEvent), changeForm(domEvent))}
	onclickcapture={changeForm}
	ondropcapture={changeForm}
	onfocusoutcapture={blurForm}
	onsubmitcapture={submitForm}
	class="px-4 sm:px-6 lg:px-8 pt-1 pb-8 lg:py-8"
>
	<!-- Below `lg`, as low as it can be, for the first field of a tab to be in the upper half of a
	     phone: one line for the way back, the title and « Publication », one for the state. On a
	     computer, « Retour » is above, and the photo of the Event beside its title. -->
	<div class="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center mb-1 lg:mb-7 lg:gap-x-8 {cover ? 'lg:grid-cols-[17rem_minmax(0,1fr)_auto]' : 'lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-4'}">
		<div class="flex lg:col-span-full"><BackLink href="/admin/events" compact /></div>
		{#if cover}
			<img src={cover.url} alt="" class="max-lg:hidden row-span-2 h-52 w-full rounded-[6.5rem] bg-muted object-cover" />
		{/if}
			<h1 class="font-serif text-[1.375rem] leading-tight max-lg:truncate lg:self-end lg:break-words {headerTitle.length > 24 ? 'editor-title-long' : 'editor-title'}">{headerTitle}</h1>
			<p class="text-foreground-alt flex items-center max-lg:col-span-full max-lg:h-8 max-lg:gap-x-3.5 max-lg:overflow-hidden max-lg:whitespace-nowrap max-lg:text-sm gap-x-2 order-1 lg:max-xl:relative lg:mt-3 lg:gap-y-2 lg:self-start lg:flex-wrap {newVersion.ready && !needsSaving ? 'max-lg:invisible' : ''}">
				<!-- Aperçu (issue 033) : ouvre la page publique — un brouillon
				     n'y est visible que pour un Admin, avec la réservation coupée. -->
				<a
					href="/events/{event.id}"
					target="_blank"
					rel="noopener"
					class="inline-flex items-center gap-1 hover:text-foreground transition-colors max-lg:order-last max-lg:ml-auto max-lg:min-h-8 max-lg:text-foreground max-lg:underline max-lg:underline-offset-4 {needsSaving ? 'max-lg:hidden' : ''}"
					title="Voir la page publique"
				>
					<Eye size={14} class="max-lg:hidden" aria-hidden="true" />
					Aperçu
				</a>
				{#if event.visibility === 'draft'}
					<!-- On a phone, « Publier » is in the place of the state. -->
					<span class="lg:hidden max-[379px]:hidden {needsSaving ? 'hidden' : ''}">Brouillon</span>
				{/if}
				<span aria-hidden="true" class="max-lg:hidden">·</span>
				<button
					type="button"
					onclick={() => (duplicateDialogOpen = true)}
					class="max-lg:hidden inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
					title="Créer une copie de cet événement sur d’autres jours"
				>
					<Copy size={14} />
					Dupliquer
				</button>
				{#if portfolioOnly}
					<span aria-hidden="true" class="max-lg:hidden">·</span>
					<span class="max-lg:hidden">Événement passé</span>
				{/if}
				{#if warnings.length > 0}
					<span aria-hidden="true" class="max-lg:hidden">·</span>
					<!-- « À vérifier » (issue 038): what is missing for publishing,
					     out of the way until asked for — the tabs already mark
					     theirs with the same hollow ring. Each item opens the tab
					     that fixes it; publishing is never refused (ADR 0008), and
					     the list stays while the Event is published. -->
					<Popover.Root bind:open={warningsOpen}>
						<Popover.Trigger
							class="inline-flex items-center gap-1.5 hover:text-foreground transition-colors cursor-pointer max-lg:order-1 max-lg:min-h-8"
							title="Ce qui manque pour publier"
						>
							<span aria-hidden="true" class="inline-block size-2 rounded-full border-[1.5px] border-current opacity-70"></span>
							<!-- Beside a save that was refused, a phone has room for the number only. -->
							{warnings.length}<span class={needsSaving ? 'max-lg:sr-only' : ''}>{' à vérifier'}</span>
						</Popover.Trigger>
						<Popover.Portal>
							<Popover.Content
								onCloseAutoFocus={(closing) => {
									if (publishAfterList) {
										publishAfterList = false;
										closing.preventDefault();
										publication?.openFrom(null);
										return;
									}
									const warning = goingTo;
									goingTo = null;
									if (!warning) return;
									// A named field takes the focus; else the list's button does.
									if (warning.field) closing.preventDefault();
									void goToWarning(warning);
								}}
								side="bottom"
								align="start"
								sideOffset={8}
								collisionPadding={16}
								role="dialog"
								aria-label="À vérifier"
								class="back-office z-[10000] w-[min(32rem,calc(100vw-2rem))] max-h-[70vh] overflow-y-auto border border-border-input rounded-lg p-4 bg-background shadow-lg"
							>
								<p class="text-base font-semibold text-foreground mb-1">À vérifier</p>
								<p class="text-sm text-muted-foreground mb-2">
									{#if event.visibility !== 'draft'}
										Cet événement est publié ; ces points lui manquent toujours.
									{:else}
										Rien n’oblige à les compléter avant de publier : la décision vous reste.
									{/if}
									Chaque point ouvre l’onglet qui le corrige.
								</p>
								<ul class="divide-y divide-border-card">
									{#each warnings as warning, i (i)}
										<li>
											<button
												type="button"
												onclick={() => {
													goingTo = warning;
													warningsOpen = false;
												}}
												class="group w-full flex items-center justify-between gap-4 py-2.5 text-left text-sm text-foreground-alt hover:text-foreground transition-colors cursor-pointer"
											>
												<span>
													{warning.message}
													{#if warning.detail}· {warning.detail}{/if}
												</span>
												<span class="flex items-center gap-1 text-xs text-foreground-alt group-hover:text-foreground whitespace-nowrap">
													{strip[panelIndex(partOfWarning(warning))]?.title}
													<ChevronRight size={14} aria-hidden="true" />
												</span>
											</button>
										</li>
									{/each}
								</ul>
								{#if event.visibility === 'draft'}
									<div class="flex justify-end pt-3 border-t border-border-card">
										<button
											type="button"
											onclick={() => {
												publishAfterList = true;
												warningsOpen = false;
											}}
											class="min-h-11 px-4 py-2 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
										>
											Publier quand même
										</button>
									</div>
								{/if}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				{/if}
				<!-- The save status (issue 016). Screen readers hear each change
				     of state once, not every tick of « il y a … ». Below `lg`, in words
				     that fit on the one line of the state; up to `xl` it stands in the
				     margin above the tabs. The form never moves when it comes. -->
				<span
					data-save-state
					class="{hasSaveStatus ? '' : 'max-lg:hidden'} lg:max-xl:absolute lg:max-xl:top-full lg:max-xl:left-0 lg:max-xl:mt-1 lg:max-xl:leading-6 max-xl:flex max-xl:gap-1 max-xl:text-sm max-xl:whitespace-nowrap xl:contents {newVersion.ready && !needsSaving ? 'max-xl:invisible' : ''}"
				>
					{#if hasSaveStatus}
						<span aria-hidden="true" class="max-xl:hidden">·</span>
						{#if saveState.status === 'saving'}
							<span aria-hidden="true">Enregistrement…</span>
						{:else if saveState.status === 'failed'}
							<span class="text-red-700 dark:text-red-300">
								<span aria-hidden="true">Échec —</span>
								<!-- A published Event retries through the bar's confirmation. -->
								<button
									type="button"
									onclick={() => (held ? askSaveAll() : void saves.retry())}
									class="underline underline-offset-2 hover:text-red-900 dark:hover:text-red-200 transition-colors cursor-pointer"
								>
									Réessayer
								</button>
							</span>
						{:else if saveState.status === 'invalid'}
							<span aria-hidden="true" class="text-red-700 dark:text-red-300">Non enregistré — à corriger</span>
						{:else if saveState.status === 'dirty'}
							<span aria-hidden="true" class="lg:hidden">Non enregistré</span>
							<span aria-hidden="true" class="max-lg:hidden">{unsavedLabel}</span>
						{:else if saveState.lastSavedAt !== null}
							<span class="lg:hidden">Enregistré</span>
							<span class="max-lg:hidden">Enregistré {formatSavedAgo(saveState.lastSavedAt, Math.max(now, saveState.lastSavedAt))}</span>
						{/if}
						{#if event.visibility === 'draft'}
							<span class="max-lg:hidden">· pas encore en ligne</span>
						{/if}
					{/if}
				</span>
				<span role="status" class="sr-only">{saveAnnouncement}</span>
			</p>
		<!-- Publication (issue 077): on the title row, from every tab. -->
		<div class="shrink-0 pl-2 lg:self-end lg:pb-1.5">
			<Publication
				bind:this={publication}
				bind:open={publicationOpen}
				{event}
				lastSeatingStart={data.lastSeatingStart ?? null}
				warnings={portfolioOnly ? warnings : publishingWarnings}
				{portfolioOnly}
				confirmedToCome={confirmedToCome(data.sessions ?? [])}
				otherSpotlight={data.otherSpotlight ?? null}
			/>
		</div>
		<!-- In the margin under the title, or below `lg` in the place of the save status: nothing
		     moves when it comes. There, its target stays off « Publier », just above. -->
		<div role="status" class="absolute left-0 lg:top-full lg:mt-1.5 max-lg:bottom-0 max-lg:[&_button]:before:-top-2 {needsSaving ? 'max-xl:hidden' : ''}">
			{#if newVersion.ready}<NewVersion onreload={reloadForNewVersion} />{/if}
		</div>
	</div>

	{#if form?.error}
		<div class="mb-6 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 px-4 py-3 rounded-lg">
			<p class="text-sm font-medium">{form.error}</p>
		</div>
	{/if}

	{#if form?.success}
		<div class="mb-6 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-300 px-4 py-3 rounded-lg">
			<p class="text-sm font-medium">{form.success}</p>
		</div>
	{/if}

	<!-- Hand-rolled tabs: bits-ui unmounts inactive panels, which would drop
	     what was typed in them. `relative`: the marks' texts for screen readers
	     are out of the flow, and would widen the page of a phone up to the last
	     tab instead of scrolling with the strip. -->
	<div {@attach followsTab(() => tabEls[activeTab])} class="relative overflow-x-auto w-full mb-2 md:mb-4 lg:mb-6">
		<div role="tablist" aria-label="Sections de l’événement" class={TAB_LIST_CLASS}>
			{#each strip as tab, i (tab.id)}
				{@const missing = portfolioOnly ? warnings.filter((warning) => tab.parts.includes(partOfWarning(warning))).length : (missingByTab.get(tab.id) ?? 0)}
				{@const error = tabErrorOf(tab.parts)}
				<button
					bind:this={tabEls[i]}
					type="button"
					role="tab"
					id="tab-{tab.id}"
					aria-selected={i === activeTab}
					aria-controls="panel-{tab.id}"
					data-state={i === activeTab ? 'active' : 'inactive'}
					tabindex={i === activeTab ? 0 : -1}
					onclick={() => selectTab(tab.id)}
					onkeydown={handleTabKeydown}
					class={TAB_TRIGGER_CLASS}
				>
					{tab.title}
					{#if tabModified(tab.parts)}
						<!-- Unsaved changes (issue 016): a shape, not only a colour, and
						     part of the tab's name for screen readers. -->
						<span aria-hidden="true" class="ml-1.5 inline-block size-1.5 rounded-full bg-current" title="Modifications non enregistrées"></span>
						<span class="sr-only">(modifications non enregistrées)</span>
					{/if}
					{#if missing > 0}
						<!-- Missing for publishing (issue 021): a hollow ring, where
						     « modifié » is a filled dot — told apart by shape, not
						     colour — and named for screen readers. -->
						<span
							aria-hidden="true"
							class="ml-1.5 inline-block size-2 rounded-full border-[1.5px] border-current opacity-70"
							title={missing === 1 ? '1 point à vérifier' : `${missing} points à vérifier`}
						></span>
						<span class="sr-only">({missing === 1 ? '1 point à vérifier' : `${missing} points à vérifier`})</span>
					{/if}
					{#if error}
						<!-- A refused or failed save (issue 017): an ✕ — a third shape,
						     beside the filled dot and the hollow ring, not colour
						     alone — named for screen readers like the others. -->
						<span
							aria-hidden="true"
							class="ml-1.5 inline-flex items-center text-red-700 dark:text-red-300"
							title={error === 'failed' ? 'Échec de l’enregistrement' : 'Non enregistré — à corriger'}
						>
							<X size={11} strokeWidth={2.5} />
						</span>
						<span class="sr-only">({error === 'failed' ? 'échec de l’enregistrement' : 'non enregistré — à corriger'})</span>
					{/if}
				</button>
			{/each}
		</div>
	</div>

	{#snippet panel(id: string, content: import('svelte').Snippet, guarded = true)}
		<div
			data-editor-tab={guarded ? id : undefined}
			data-editor-autosave={autosaved(id) ? '' : undefined}
			hidden={activeTab !== panelIndex(id)}
			role="tabpanel"
			id="panel-{id}"
			aria-labelledby="tab-{id}"
			class="lg:pt-2"
		>
			{@render content()}
		</div>
	{/snippet}

	{#snippet essentiel()}
		<Essentiel bind:this={essentielTab} {event} {portfolioOnly} />
	{/snippet}
	{#snippet lieu()}
		<Lieu bind:this={lieuTab} {event} past={portfolioOnly} zones={data.timeZones ?? []} locked={data.timeZoneLocked ?? false} bind:timeZone />
	{/snippet}
	{#snippet seatings()}
		<Seatings bind:this={seatingsTab} {data} timeZone={data.event.timeZone} {portfolioOnly} reserved={bookedDays} menuBook={portfolioOnly ? () => pricingTab : undefined} />
	{/snippet}
	{#snippet pricing()}
		<Pricing bind:this={pricingTab} {data} meals={seatingsTab?.pickedMeals()} menusOnly={portfolioOnly} usual={portfolioOnly ? () => seatingsTab?.usualMeals() : undefined} />
	{/snippet}
	{#snippet programme()}<Programme bind:this={programmeTab} {event} talents={data.talents ?? []} creditsOnly={portfolioOnly} />{/snippet}
	{#snippet visuels()}<Photos bind:this={visualsTab} event={data.event} onAltChange={handleAltChange} />{/snippet}
	{#snippet pratique()}
		<PracticalInfo bind:this={practicalTab} {event} dietaryRoles={data.dietaryRoles} />
	{/snippet}
	{#snippet apresEvenement()}
		<AfterEvent bind:this={afterEventTab} {event} days={data.days} />
	{/snippet}
	{#snippet portfolio()}
		<Portfolio bind:this={portfolioTab} {event} lastSeatingStart={data.lastSeatingStart ?? null} warnings={portfolioWarnings} onAltChange={handleAltChange} />
	{/snippet}

	{#snippet part(id: string, content: import('svelte').Snippet, name = id)}
		<div data-editor-tab={id} data-editor-autosave={autosaved(id) ? '' : undefined} id="panel-{name}" class="scroll-mt-6">
			{@render content()}
		</div>
	{/snippet}
	{#snippet photosPart()}
		<Portfolio bind:this={portfolioTab} {event} part="photos" onAltChange={handleAltChange} />
	{/snippet}
	{#snippet recap()}<Portfolio bind:this={recapPart} {event} part="recap" />{/snippet}
	{#snippet notes()}<PastNotes bind:this={notesPart} {event} />{/snippet}

	<!-- The tabs of a past Event. -->
	{#snippet pastTexts()}
		<div class="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 lg:grid-cols-2 items-start">
			<div class="space-y-8">
				{@render part('essentiel', essentiel)}
				{@render part('lieu', lieu)}
				{@render part('programme', programme)}
			</div>
			<div class="space-y-8">
				{@render part('portfolio', recap, 'recap')}
				{@render part('notes', notes)}
			</div>
		</div>
	{/snippet}
	{#snippet pastDates()}
		<div class="space-y-4">
			{@render part('tarifs', pricing)}
			{@render part('dates-seances', seatings)}
		</div>
	{/snippet}
	{#snippet pastPhotos()}{@render part('portfolio', photosPart)}{/snippet}

	{#if portfolioOnly}
		{@render panel('textes', pastTexts, false)}
		{@render panel('dates', pastDates, false)}
		{@render panel('photos', pastPhotos, false)}
	{:else}
	{@render panel('essentiel', essentiel)}
	{@render panel('lieu', lieu)}
	{@render panel('dates-seances', seatings)}
	{@render panel('tarifs', pricing)}
		{@render panel('programme', programme)}
		{@render panel('visuels', visuels)}
		{@render panel('pratique', pratique)}
		{@render panel('apres-evenement', apresEvenement)}
	{@render panel('portfolio', portfolio)}

	{#snippet team()}<Team bind:this={teamTab} {data} {form} bind:eventStaff />{/snippet}
	{#snippet brief()}<Brief bind:this={briefTab} {data} active={activeTab === panelIndex('brief')} />{/snippet}
	{#snippet tasks()}<Tasks bind:this={tasksTab} {data} {form} {eventStaff} />{/snippet}
	{#snippet reservations()}<Reservations {data} />{/snippet}
	{#snippet bilan()}<Bilan {data} />{/snippet}
	{#snippet promotions()}<PromoCodes {data} {form} />{/snippet}
	{@render panel('team', team, false)}
	{@render panel('brief', brief)}
	{@render panel('tasks', tasks, false)}
	{@render panel('reservations', reservations, false)}
	{@render panel('bilan', bilan, false)}
	{@render panel('promotions', promotions, false)}
	{/if}

	<div class="lg:hidden mt-6 border-t border-border-card pt-4">
		<button
			type="button"
			onclick={() => (duplicateDialogOpen = true)}
			class="inline-flex min-h-11 items-center gap-1.5 text-sm text-foreground-alt hover:text-foreground transition-colors cursor-pointer"
		>
			<Copy size={14} aria-hidden="true" />
			Dupliquer
		</button>
	</div>

	{#if held && heldTabs.length > 0}
		<!-- Held edits of a published Event (issue 020): nothing reaches
		     visitors or Ticket holders before « Enregistrer » is confirmed. -->
		<section
			aria-label="Modifications en attente"
			{@attach raisesToasts}
			class="sticky bottom-4 z-20 mt-6 bg-background rounded-lg border border-border-card p-4 flex flex-col gap-3 sm:flex-row sm:items-center"
		>
			<div class="text-sm">
				<p role="status" class="font-medium text-foreground">
					{savingAll ? 'Enregistrement…' : portfolioOnly ? 'Modifications non enregistrées' : `${modifiedTabsLabel(heldTabs.length)}, non enregistré${heldTabs.length > 1 ? 's' : ''}`}
				</p>
				{#if stillUnsaved.length > 0 && !savingAll}
					<ul class="mt-1 space-y-0.5 text-red-700 dark:text-red-300">
						{#each stillUnsaved as tab (tab.id)}
							<li>
								<button
									type="button"
									onclick={() => selectTab(tab.id === 'portfolio' && tabErrorOf(['recap']) ? 'recap' : tab.id)}
									class="underline underline-offset-2 hover:text-red-900 dark:hover:text-red-200 transition-colors cursor-pointer"
								>« {tab.title} »</button>
								non enregistré{tab.message ? ` : ${tab.message}` : ''}
								{#if tab.signIn}<SignIn />{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-muted-foreground">{heldNotice(heldTabs)}</p>
				{/if}
			</div>
			<div class="flex gap-3 sm:ml-auto sm:shrink-0">
				<button
					type="button"
					onclick={() => (confirmDiscardOpen = true)}
					disabled={savingAll || discarding}
					aria-haspopup="dialog"
					class="px-4 py-2 min-h-11 sm:min-h-0 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors disabled:opacity-60"
				>
					<!-- On one line on a phone; the window that asks says it whole. -->
					Abandonner <span class="max-sm:sr-only">les modifications</span>
				</button>
				<button
					bind:this={saveAllButton}
					type="button"
					onclick={askSaveAll}
					disabled={savingAll || discarding || mediaSending.busy}
					aria-haspopup="dialog"
					class="px-4 py-2 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-colors disabled:opacity-60"
				>
					{mediaSending.busy ? mediaSending.doing : savingAll ? 'Enregistrement…' : 'Enregistrer'}
				</button>
			</div>
		</section>
	{/if}
</div>

<Modal
	bind:isOpen={confirmSaveOpen}
	title="Enregistrer les modifications ?"
	description={[saveConsequence(heldTabs), movedGuests].filter(Boolean).join(' ')}
>
	<p class="text-sm text-foreground-alt">
		{portfolioOnly ? 'Ce qui a changé :' : heldTabs.length === 1 ? 'Onglet modifié :' : 'Onglets modifiés :'}
	</p>
	<ul class="my-2 space-y-1.5 text-sm text-foreground-alt list-disc pl-5">
		{#each heldTabs as tab (tab.id)}
			<li>
				{tab.title}
				{#if tab.id === 'tarifs' && addedMeals.length > 0}
					<ul class="mt-0.5 space-y-0.5">
						{#each addedMeals as line, i (i)}
							<li>{line}</li>
						{/each}
					</ul>
				{/if}
			</li>
		{/each}
	</ul>
	<div class="flex justify-end gap-3 mt-4">
		<button
			type="button"
			onclick={() => (confirmSaveOpen = false)}
			class="px-4 py-2 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors"
		>
			Retour
		</button>
		<button
			type="button"
			onclick={() => void confirmSave()}
			disabled={counting}
			class="px-4 py-2 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-colors disabled:opacity-60"
		>
			Enregistrer
		</button>
	</div>
</Modal>

<Modal
	bind:isOpen={outdatedOpen}
	title={outdated ? changedElsewhere(outdated.changedAt, new Date(now)) : undefined}
	description="Enregistrer remplacera ces changements."
>
	<div class="flex flex-wrap justify-end gap-3 mt-4">
		<!-- In a page of its own: what was typed here stays, to be compared. -->
		<a
			href="/admin/events/{event.id}#{outdated?.tab}"
			target="_blank"
			rel="noopener"
			class="inline-flex items-center px-4 py-2 min-h-11 sm:min-h-0 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors"
		>
			Voir la version actuelle
		</a>
		<button
			type="button"
			onclick={replaceOutdated}
			class="px-4 py-2 min-h-11 sm:min-h-0 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-colors"
		>
			Enregistrer quand même
		</button>
	</div>
</Modal>

<Modal
	bind:isOpen={confirmDiscardOpen}
	title="Abandonner les modifications ?"
	description={discardConsequence(heldTabs)}
>
	<div class="flex justify-end gap-3 mt-4">
		<button
			type="button"
			onclick={() => (confirmDiscardOpen = false)}
			class="px-4 py-2 min-h-11 sm:min-h-0 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors"
		>
			Retour
		</button>
		<button
			type="button"
			onclick={() => void discardHeld()}
			class="px-4 py-2 min-h-11 sm:min-h-0 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-colors"
		>
			Abandonner
		</button>
	</div>
</Modal>

<LeaveDialog {guard} description="Les modifications non enregistrées de cet événement seront perdues." />

<DuplicateEventDialog
	bind:isOpen={duplicateDialogOpen}
	eventId={event.id}
	eventTitle={headerTitle}
	servedKinds={duplicateKinds}
	timeZone={event.timeZone}
/>

<style>
	/* A Draft's tabs save themselves (issues 018, 019); a published
	   Event saves through its bar (issue 020). */
	:global([data-editor-autosave] [data-editor-save]),
	:global([data-editor-held] [data-editor-save]) {
		display: none;
	}

	/* Out of the reach of the rule of the titles of the two apps (app.css). */
	@media (min-width: 64rem) {
		h1.editor-title {
			font-size: clamp(3rem, 4.8vw, 5rem);
			line-height: 1;
		}
		h1.editor-title-long {
			font-size: clamp(2.25rem, 3vw, 3.25rem);
			line-height: 1.05;
		}
	}
</style>
