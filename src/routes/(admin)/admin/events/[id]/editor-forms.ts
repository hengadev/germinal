import { refreshAll } from '$app/navigation';
import { tick } from 'svelte';
import type { ActionResult } from '$app/forms';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';
import { sending, toastProblem, unanswered, type Options, type Says } from '#lib/utils/sending.svelte.ts';
import { clearFieldErrors, showFieldErrors } from '#lib/utils/editor-field-errors.ts';
import { EDITOR_OWN_CHANGE_EVENT, reportSave, type OwnChange } from '#lib/utils/editor-save-form.ts';
import type { SaveOutcome } from '#lib/utils/editor-save.ts';

/**
 * Shared by the Event editor's tabs (issue 036). Each tab posts its own
 * form, always on a saved Event (ADR 0010).
 */

type Toast = Pick<ToastState, 'success' | 'error'>;

/**
 * How a save action answered, for the editor's save controller (issue
 * 016): a refusal (4xx) is `invalid`, anything else that did not go
 * through is `failed`. Both carry the action's message and, where it
 * names them (issue 017), the fields at fault. `outdated`: the Event has
 * changed since the page was filled, and nothing was saved.
 */
export function saveOutcomeOf(result: ActionResult): SaveOutcome {
	if (result.type === 'success' || result.type === 'redirect') return { ok: true };
	if (result.type === 'failure') {
		const data = result.data as { error?: string; fields?: unknown; outdated?: string } | undefined;
		if (data?.outdated) return { ok: false, reason: 'outdated', changedAt: data.outdated };
		const fields = Array.isArray(data?.fields)
			? data.fields.filter((field): field is string => typeof field === 'string')
			: undefined;
		return {
			ok: false,
			reason: result.status < 500 ? 'invalid' : 'failed',
			message: data?.error,
			...(fields && fields.length > 0 ? { fields } : {}),
		};
	}
	const problem = unanswered(result, 'text');
	return { ok: false, reason: 'failed', message: problem?.text, ...(problem?.signIn ? { signIn: true } : {}) };
}

/**
 * Tell the editor holding `form` that this answer changed the Event, before
 * the page data is reloaded: a change of its own is not one to ask about.
 */
export function reportOwnChange(form: HTMLFormElement | null | undefined, result: ActionResult): void {
	if (result.type !== 'success' && result.type !== 'failure') return;
	const changed = (result.data as { changed?: { from: string; to: string } } | undefined)?.changed;
	if (!changed) return;
	const detail: OwnChange = { ...changed, saved: result.type === 'success' };
	form?.dispatchEvent(new CustomEvent<OwnChange>(EDITOR_OWN_CHANGE_EVENT, { bubbles: true, detail }));
}

/** Marks a tab panel whose forms save themselves (a Draft's, issue 018). */
export const AUTOSAVE_ATTRIBUTE = 'data-editor-autosave';

/** Marks the editor's root: a save of all its tabs is batched on it. */
export const EDITOR_ROOT_ATTRIBUTE = 'data-editor-root';

// Refreshes put off until a save of every held tab is over (issue 020),
// per editor root: one editor can open over another (« Dupliquer »).
const batches = new WeakMap<Element, (() => void)[]>();
// Those of a save that could not read the page again: they wait for the next one.
const owed = new WeakMap<Element, (() => void)[]>();

/**
 * A published Event's tabs are about to be saved all at once (issue 020):
 * until `finishSaveBatch`, a tab of `root` saved does not reload the page
 * data, so the whole save refreshes once.
 */
export function startSaveBatch(root: Element): void {
	batches.set(root, owed.get(root) ?? []);
}

/**
 * The save of every held tab is over: reload the page data once — if
 * anything was saved — then let each saved tab take back what the server
 * made of it. Not once the session has ended (`signedOut`): reading the page
 * would put the login page in its place, and lose the tabs not saved.
 */
export async function finishSaveBatch(root: Element, anySaved: boolean, signedOut = false): Promise<void> {
	const refreshes = batches.get(root) ?? [];
	batches.delete(root);
	owed.set(root, refreshes);
	if (!anySaved || signedOut) return;
	owed.delete(root);
	await refreshAll();
	for (const refresh of refreshes) refresh();
	await tick();
}

/**
 * A tab of `form` was saved: reload the page data, then run `refresh` —
 * or, during a save of every held tab, leave both to its end, unless the
 * next tab needs what was saved (`atOnce`).
 */
export async function refreshAfterSave(form: HTMLFormElement | undefined, refresh?: () => void, atOnce = false): Promise<void> {
	const root = form?.closest(`[${EDITOR_ROOT_ATTRIBUTE}]`);
	const pending = root ? batches.get(root) : undefined;
	if (pending && !atOnce) {
		if (refresh) pending.push(refresh);
		return;
	}
	await refreshAll();
	if (refresh) {
		refresh();
		// The form posts what the DOM holds: let the refresh reach it.
		await tick();
	}
}

/**
 * Answer a tab's save: a toast, then fresh data. Returns whether the save
 * went through (so the tab can reset its drafts). Reports the outcome on
 * `form` to the editor's save controller (issue 016).
 *
 * A form that saves itself (issue 018) gets no success toast: the header's
 * save status says it, unless the save went through with a warning (the
 * English could not be translated). Errors always show.
 *
 * `refresh` takes back from the fresh data what the server made of the save
 * (generated English). It runs before the controller hears of the save, so
 * a follow-up save posts the refreshed form, never the stale one. `atOnce`:
 * even during a save of every held tab.
 */
export async function handleTabResult(
	result: ActionResult,
	toast: Toast,
	successFallback: string,
	form?: HTMLFormElement,
	refresh?: () => void,
	atOnce = false,
	says: Says = 'text'
): Promise<boolean> {
	reportOwnChange(form, result);
	if (result.type === 'success') {
		const data = result.data as { success?: string; translationFailed?: boolean } | undefined;
		const quiet = form?.closest(`[${AUTOSAVE_ATTRIBUTE}]`) != null && !data?.translationFailed;
		if (!quiet) toast.success(data?.success ?? successFallback);
		await refreshAfterSave(form, refresh, atOnce);
		reportSave(form, { ok: true });
		if (form) clearFieldErrors(form);
		return true;
	}
	const outcome = saveOutcomeOf(result);
	// The editor asks what to do: nothing is wrong with what was typed.
	if (!outcome.ok && outcome.reason === 'outdated') {
		reportSave(form, outcome);
		return false;
	}
	if (result.type === 'failure') {
		toast.error('Erreur', (result.data as { error?: string } | undefined)?.error ?? 'Une erreur est survenue');
	}
	const problem = unanswered(result, says);
	if (problem) toastProblem(toast, problem);
	// A refusal that names its fields shows under them (issue 017); any
	// other answer clears what an earlier refusal showed there.
	if (form && !outcome.ok && outcome.fields !== undefined) {
		showFieldErrors(form, outcome.message ?? 'Une erreur est survenue', outcome.fields);
	} else if (form) {
		clearFieldErrors(form);
	}
	reportSave(form, outcome);
	return false;
}

/**
 * The save of a tab's form, answered by `handleTabResult`. `refresh` is given
 * what the server answered.
 */
export function tabSaving(
	toast: Toast,
	successFallback: string,
	{ before, saved, refresh, atOnce }: {
		before?: Options['before'];
		saved?: () => void;
		refresh?: (answer: Record<string, any>) => void;
		atOnce?: () => boolean;
	} = {}
) {
	return sending({
		says: 'text',
		before,
		answered: (result, form) => {
			const answer = result.type === 'success' ? (result.data ?? {}) : {};
			if (result.type === 'success') saved?.();
			return handleTabResult(result, toast, successFallback, form, refresh && (() => refresh(answer)), atOnce?.());
		},
	});
}

/** The saved Event as the editor's tabs read it. */
export interface EditorEvent {
	id: string;
	titleEn: string | null;
	titleFr: string | null;
	subtitleEn: string | null;
	subtitleFr: string | null;
	descriptionEn: string | null;
	descriptionFr: string | null;
	locationEn: string | null;
	locationFr: string | null;
	venueNameEn: string | null;
	venueNameFr: string | null;
	streetAddressEn: string | null;
	streetAddressFr: string | null;
	districtEn: string | null;
	districtFr: string | null;
	cityEn: string | null;
	cityFr: string | null;
	postalCode: string | null;
	countryEn: string | null;
	countryFr: string | null;
	timeZone: string;
	collaborators: string | null;
	timings: string | null;
	curatorEn: string | null;
	curatorFr: string | null;
	admissionInfoEn: string | null;
	admissionInfoFr: string | null;
	/** Internal Notes (issue 039): only Admins ever see them. */
	internalNotes?: string | null;
	// Practical Info (issue 040): Ticket holders only, never public.
	practicalInfoEn: string | null;
	practicalInfoFr: string | null;
	/** Whether the booking form asks for Dietary Requirements (issue 041). */
	askDietaryRequirements?: boolean;
	/** The post-event Thank-you (issue 054). */
	thankYouEnabled?: boolean;
	thankYouMessageFr?: string | null;
	thankYouMessageEn?: string | null;
	thankYouLinkUrl?: string | null;
	thankYouLinkLabelFr?: string | null;
	thankYouLinkLabelEn?: string | null;
	/** The Recap (issue 045), for the Portfolio project page. */
	recapEn?: string | null;
	recapFr?: string | null;
	/** The project tint (issue 085): #rrggbb, or null for none. */
	tintColor?: string | null;
	/** Visuals and Event Photos alike (issue 045); each tab reads its own. */
	media?: import('#lib/types/media.ts').Media[] | null;
	visibility: 'draft' | 'private' | 'public';
	isSpotlight: boolean | null;
	isPortfolio: boolean | null;
}
