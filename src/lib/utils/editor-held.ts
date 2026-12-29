/**
 * A published Event's held edits (ADR 0010, issue 020) — pure, no DOM.
 *
 * On a Private or Public Event the editor holds every edit until the Admin
 * confirms: a bar counts the modified tabs, a dialog names them, and a
 * save of them all is reported in one go. The save controller counts units
 * (a form each); these helpers speak in tabs, as the Admin sees them — a
 * tab with several forms (« Portfolio ») is one tab.
 */
import { formatCurrency } from './currency';
import type { TabSaveResult, TabSaveState } from './editor-save';
import { problemOf } from './sending.svelte.ts';
import { dayOf } from './event-time';
import { formatDay, hourOf, PARIS } from './french-dates.ts';
import type { ServiceKind } from './seating-times';

/** A tab of the editor, as its labels name it. */
export interface HeldTab {
	id: string;
	title: string;
}

/** States that hold changes not yet stored. */
const UNSAVED: ReadonlySet<TabSaveState> = new Set(['dirty', 'saving', 'invalid', 'failed']);

/** The tab a unit of the save controller belongs to (`portfolio:recap`). */
export function tabOfUnit(unitId: string): string {
	return unitId.split(':')[0];
}

/** The tabs holding changes not yet stored, in the editor's order. */
export function modifiedTabs(units: Readonly<Record<string, TabSaveState>>, tabs: readonly HeldTab[]): HeldTab[] {
	const modified = new Set(
		Object.entries(units)
			.filter(([, state]) => UNSAVED.has(state))
			.map(([unitId]) => tabOfUnit(unitId))
	);
	return tabs.filter((tab) => modified.has(tab.id));
}

/** Tabs written for the staff: saving them changes nothing online. */
const STAFF_TABS: ReadonlySet<string> = new Set(['brief']);
const isForStaff = (tab: HeldTab) => STAFF_TABS.has(tab.id);

/** What a save of the modified `tabs` changes, and for whom, before it is confirmed. */
export function saveConsequence(tabs: readonly HeldTab[]): string {
	if (tabs.length > 0 && tabs.every(isForStaff)) return 'Le brief est destiné au staff : les visiteurs ne le voient pas.';
	const except = tabs.some(isForStaff) ? ', sauf le brief, destiné au staff' : '';
	return `Elles deviennent aussitôt visibles des visiteurs et des détenteurs d’un billet${except}.`;
}

/** The guests of a Seating whose hour changes are told nothing by the save: said before it. */
export function movedNotice(count: number): string {
	if (count === 0) return '';
	return count === 1
		? '1 réservation confirmée change d’heure. Aucun message ne lui est envoyé.'
		: `${count} réservations confirmées changent d’heure. Aucun message ne leur est envoyé.`;
}

/** What taking the Event off the site does to who has booked it. */
export function offlineConsequence(count: number): string {
	const kept = count === 1 ? '1 réservation confirmée reste valable' : `${count} réservations confirmées restent valables`;
	return `Sa page ne sera plus accessible. ${kept} et personne n’est prévenu.`;
}

/** Who sees nothing of the modified `tabs` until they are saved. */
export function heldNotice(tabs: readonly HeldTab[]): string {
	return tabs.length > 0 && tabs.every(isForStaff)
		? 'Le staff ne voit rien avant l’enregistrement.'
		: 'Rien n’est visible en ligne avant l’enregistrement.';
}

/** What dropping the changes of the modified `tabs` does, by their names. */
export function discardConsequence(tabs: readonly HeldTab[]): string {
	// The window fades for a moment after the changes are gone.
	if (tabs.length === 0) return '';
	const version = tabs.some(isForStaff) ? 'à la version enregistrée' : 'à la version en ligne';
	return `${tabs.map((tab) => tab.title).join(', ')} ${tabs.length === 1 ? 'revient' : 'reviennent'} ${version}.`;
}

/** « Cet événement a été modifié sur un autre écran à 17 h 47. », in Paris time; « le
 * 9 janvier à 17 h 47 » when that was another day: a page can stay open for long. */
export function changedElsewhere(changedAt: string, now: Date | string): string {
	const day = dayOf(changedAt, PARIS);
	const on = day === dayOf(now, PARIS) ? '' : `le ${formatDay(day, { day: 'numeric', month: 'long' })} `;
	return `Cet événement a été modifié sur un autre écran ${on}à ${hourOf(changedAt, PARIS)}.`;
}

/** « 1 onglet modifié », « 3 onglets modifiés ». */
export function modifiedTabsLabel(count: number): string {
	return count === 1 ? '1 onglet modifié' : `${count} onglets modifiés`;
}

/** « « Lieu » », « « Lieu » et « Visuels » », « « A », « B » et « C » ». */
export function quoteList(titles: readonly string[]): string {
	const quoted = titles.map((title) => `« ${title} »`);
	if (quoted.length <= 1) return quoted.join('');
	return `${quoted.slice(0, -1).join(', ')} et ${quoted[quoted.length - 1]}`;
}

/**
 * What the meals about to be added will cost, for the dialog: « Dîner du
 * vendredi 29 janvier : 72,00 € par convive », « 5 dîners ajoutés : … ».
 * Prices in major units, null while not set.
 */
export function newMealLines(meals: readonly { date: string; kind: ServiceKind; price: number | null }[], currency: string): string[] {
	const groups = new Map<string, (typeof meals)[number][]>();
	for (const meal of meals) {
		const key = `${meal.kind}:${meal.price}`;
		groups.set(key, [...(groups.get(key) ?? []), meal]);
	}
	return [...groups.values()].map((group) => {
		const [{ date, kind, price }] = group;
		const several = group.length > 1;
		const name = kind === 'lunch' ? 'déjeuner' : 'dîner';
		const which = several
			? `${group.length} ${name}s ajoutés`
			: `${name === 'dîner' ? 'Dîner' : 'Déjeuner'} du ${formatDay(date, { weekday: 'long', day: 'numeric', month: 'long' })}`;
		const cost =
			price === null || Number.isNaN(price) ? `sans prix, donc pas réservable${several ? 's' : ''}`
			: price === 0 ? `gratuit${several ? 's' : ''}`
			: `${formatCurrency(Math.round(price * 100), currency, 'fr-FR')} par convive`;
		return `${which} : ${cost}`;
	});
}

/** A tab whose save did not go through, and why when known. */
export interface UnsavedTab extends HeldTab {
	message?: string;
	/** The session has ended: the message goes with a link to the login page. */
	signIn?: boolean;
}

export interface SaveAllReport {
	/** Tabs whose every unit saved. */
	saved: HeldTab[];
	/** Tabs with a unit that did not save; their edits are kept. */
	unsaved: UnsavedTab[];
}

/**
 * What a save of every held tab did, per tab, in the editor's order: a tab
 * is saved only if each of its units is. A unit not sent (`cancelled`)
 * counts as not saved, without a message.
 */
export function saveAllReport(results: readonly TabSaveResult[], tabs: readonly HeldTab[]): SaveAllReport {
	const outcomes = new Map<string, { ok: boolean; messages: Set<string>; signIn?: boolean }>();
	for (const { id, outcome } of results) {
		const tabId = tabOfUnit(id);
		const entry = outcomes.get(tabId) ?? { ok: true, messages: new Set() };
		if (!outcome.ok) {
			entry.ok = false;
			// A tab with two forms may be told the same of both.
			if (outcome.message) entry.messages.add(outcome.message);
			if (outcome.signIn) entry.signIn = true;
		}
		outcomes.set(tabId, entry);
	}
	const saved: HeldTab[] = [];
	const unsaved: UnsavedTab[] = [];
	for (const tab of tabs) {
		const entry = outcomes.get(tab.id);
		if (!entry) continue;
		if (entry.ok) saved.push(tab);
		else {
			unsaved.push({
				...tab,
				...(entry.messages.size > 0 ? { message: [...entry.messages].join(' ') } : {}),
				...(entry.signIn ? { signIn: true } : {}),
			});
		}
	}
	return { saved, unsaved };
}

/** The one toast reporting a save of every held tab. */
export function saveAllToast(report: SaveAllReport): { level: 'success' | 'error'; title: string; message: string; signIn?: boolean } {
	if (report.unsaved.length === 0) {
		const online = report.saved.some(isForStaff) ? '' : ' et visibles en ligne';
		return { level: 'success', title: 'Succès', message: `Modifications enregistrées${online}.` };
	}
	const which = quoteList(report.unsaved.map((tab) => tab.title));
	const signIn = report.unsaved.some((tab) => tab.signIn);
	const kept = signIn ? problemOf(401, 'text').text : report.unsaved.length === 1 ? 'Ses modifications sont conservées.' : 'Leurs modifications sont conservées.';
	const savedToo = report.saved.length > 0 ? ` Enregistré : ${quoteList(report.saved.map((tab) => tab.title))}.` : '';
	return { level: 'error', title: 'Erreur', message: `Non enregistré : ${which}. ${kept}${savedToo}`, ...(signIn ? { signIn } : {}) };
}
