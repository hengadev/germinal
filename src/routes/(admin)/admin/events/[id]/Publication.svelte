<script lang="ts">
	// « Publication » control (ADR 0010, issue 077): Visibility, Spotlight
	// and Portfolio, posted to their own action the moment they change.
	// It lives on the editor's title row, reachable from every tab: a
	// status pill that opens the full controls in a popover, and on a Draft
	// « Publier », which opens the same one. One choice, one save: a choice
	// made while one is on its way waits for it, and only the last is sent.
	// Not a unit of the editor's save controller (`data-editor-skip`): its
	// changes are saved here, never marking a tab modified.
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Popover } from 'bits-ui';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { handleTabResult, reportOwnChange, type EditorEvent } from './editor-forms';
	import { Sparkles, LayoutGrid, ChevronDown } from '@lucide/svelte';
	import Question, { type Asked } from '#lib/components/admin/Question.svelte';
	import { offlineConsequence } from '#lib/utils/editor-held.ts';
	import {
		VISIBILITIES,
		VISIBILITY_LABELS,
		canBeSpotlight,
		canJoinPortfolio,
		type Visibility,
	} from '#lib/utils/event-access.ts';
	import { longDate, PARIS } from '#lib/utils/french-dates.ts';
	import type { EventWarning } from '#lib/utils/event-warnings.ts';

	let {
		event,
		lastSeatingStart = null,
		warnings = [],
		portfolioOnly = false,
		confirmedToCome = 0,
		otherSpotlight = null,
		open = $bindable(false),
	}: {
		event: EditorEvent;
		/** Start of the Event's last Seating, for the Portfolio rule (issue 044). */
		lastSeatingStart?: Date | string | null;
		/** What is missing for publishing (issue 038), for the confirmation
		 * shown when the Event leaves Brouillon. */
		warnings?: EventWarning[];
		/** A Portfolio-only Event (issue 078) not yet in the Portfolio
		 * gets the « Ajouter au Portfolio » main action (issue 080). */
		portfolioOnly?: boolean;
		/** Confirmed Reservations for Seatings to come, as the page was read. */
		confirmedToCome?: number;
		/** The name of the Spotlight, when it is another Event. */
		otherSpotlight?: string | null;
		/** Whether the menu is open. */
		open?: boolean;
	} = $props();

	const uid = $props.id();

	const toast = getToastContext();
	let publicationFormEl: HTMLFormElement | undefined = $state();

	type Choice = { visibility: Visibility; isSpotlight: boolean; isPortfolio: boolean };
	const read = (): Choice => ({
		visibility: event?.visibility ?? 'draft',
		isSpotlight: event?.isSpotlight ?? false,
		isPortfolio: event?.isPortfolio ?? false,
	});
	const same = (a: Choice, b: Choice) =>
		a.visibility === b.visibility && a.isSpotlight === b.isSpotlight && a.isPortfolio === b.isPortfolio;

	/** What the server holds, as far as this page knows. */
	let saved = $state.raw(read());
	/** What the label and the menu show: the last choice, or what is saved. */
	let shown = $state.raw(read());
	/** On its way, until the page has been read again. */
	let saving = $state(false);
	/** What the form posts. */
	let sent: Choice = read();

	// Only a Public Event can be the Spotlight: choosing Brouillon or Privé
	// clears it (issue 032).
	const spotlightAllowed = $derived(canBeSpotlight(shown));

	// The Portfolio (issue 044): an Event joins it only once its last
	// Seating has started — until then the choice is the server's to refuse.
	const portfolioJoinable = $derived(
		canJoinPortfolio(
			{ ...shown, lastSeatingStart: lastSeatingStart ? new Date(lastSeatingStart) : null },
			new Date()
		)
	);

	// Kept once another Event has had the place, so that the menu does not shrink under the pointer.
	let replaced = $state(untrack(() => otherSpotlight));
	$effect(() => {
		if (otherSpotlight) replaced = otherSpotlight;
	});

	const VISIBILITY_HINTS: Record<Visibility, string> = {
		draft: 'Visible des seuls administrateurs. Sa page publique répond « introuvable ».',
		private: 'Accessible avec son lien, sans apparaître sur le site.',
		public: 'Visible sur le site, et ouvert à tous.',
	};

	// The Event may have been published, or taken back, on another screen: the
	// next choice posts the three values, and must not bring back an old one.
	$effect(() => {
		void [event.visibility, event.isSpotlight, event.isPortfolio];
		untrack(() => {
			saved = read();
			if (!saving) shown = saved;
		});
	});

	// ---- The menu, and where the keyboard goes back ----

	let pill: HTMLElement | null = $state(null);
	/** « Publier » and the label: the menu opens under them, whichever is on screen. */
	let group: HTMLElement | null = $state(null);
	let publishButton: HTMLButtonElement | undefined = $state();
	let radios: HTMLButtonElement[] = $state([]);
	/** The button that has opened the menu, when it is not the label. */
	let openedBy: HTMLElement | null = null;
	/** A question takes the place of the menu: it gives the keyboard back itself. */
	let asking = false;

	/** Open the menu from a button that is not the label. */
	export function openFrom(button: HTMLElement | null) {
		openedBy = button;
		open = true;
	}

	/** « Publier »: the menu. For a past Event, « Mettre en ligne »: at once Public and in
	 * the Portfolio, or the menu, which says why, while that cannot be. */
	export function publishFrom(button: HTMLElement) {
		if (open) open = false;
		else if (portfolioOnly && portfolioJoinable && !shown.isPortfolio) addToPortfolio();
		else openFrom(button);
	}

	function backToButton() {
		openedBy?.focus({ preventScroll: true });
		if (!openedBy || document.activeElement !== openedBy) pill?.focus({ preventScroll: true });
		return document.activeElement as HTMLElement;
	}

	/** Close the menu, and put the keyboard on the button that opened it, for the window to come. */
	async function closeMenu() {
		if (!open) return document.activeElement as HTMLElement;
		asking = true;
		open = false;
		await tick();
		return backToButton();
	}

	// Only the arrows, Home, End and a letter move: Enter and Space press the button.
	function moveInChoices(keyEvent: KeyboardEvent, at: number) {
		if (keyEvent.ctrlKey || keyEvent.metaKey || keyEvent.altKey) return;
		const count = VISIBILITIES.length;
		const { key } = keyEvent;
		let to: number | undefined =
			key === 'ArrowDown' || key === 'ArrowRight' ? (at + 1) % count
			: key === 'ArrowUp' || key === 'ArrowLeft' ? (at + count - 1) % count
			: key === 'Home' ? 0
			: key === 'End' ? count - 1
			: undefined;
		if (to === undefined && key.length === 1 && key !== ' ') {
			// The next one of that letter: « Privé » and « Public » share theirs.
			to = [...VISIBILITIES.keys()]
				.map((i) => (at + 1 + i) % count)
				.find((i) => VISIBILITY_LABELS[VISIBILITIES[i]].toLowerCase().startsWith(key.toLowerCase()));
		}
		if (to === undefined) return;
		keyEvent.preventDefault();
		radios[to]?.focus();
	}

	// ---- One choice, one save ----

	// Publishing confirmation (issue 038, ADR 0008): taking a Brouillon out
	// of Draft with points missing asks first (« Publier quand même » /
	// « Annuler »); with nothing missing, it goes straight through.
	let publishDialogOpen = $state(false);
	let toPublish: Choice | null = null;
	let question = $state<Question>();

	function choose(next: Choice) {
		// A choice out of Public takes the Spotlight with it, in the same save.
		if (!canBeSpotlight(next)) next = { ...next, isSpotlight: false };
		shown = next;
		if (!saving) void proceed(next);
	}

	/** Ask what has to be asked, then send. Nothing is shown as chosen before the answer. */
	async function proceed(next: Choice) {
		if (same(next, saved)) return;
		const online = saved.visibility !== 'draft';
		if (online && next.visibility === 'draft' && confirmedToCome > 0) {
			await askOffline(next, confirmedToCome);
		} else if (!online && next.visibility !== 'draft' && warnings.length > 0) {
			shown = saved;
			toPublish = next;
			await closeMenu();
			publishDialogOpen = true;
		} else {
			send(next);
		}
	}

	function send(next: Choice) {
		shown = sent = next;
		saving = true;
		publicationFormEl?.requestSubmit();
	}

	const fieldsOf = (next: Choice) => ({
		visibility: next.visibility,
		isSpotlight: String(next.isSpotlight),
		isPortfolio: String(next.isPortfolio),
		// Going offline says how many Reservations the Admin knows of.
		...(saved.visibility !== 'draft' && next.visibility === 'draft' ? { reservationsTold: String(confirmedToCome) } : {}),
	});

	function offlineQuestion(next: Choice, count: number): Asked {
		return {
			title: 'Retirer cet événement du site ?',
			text: offlineConsequence(count),
			confirm: 'Retirer du site',
			doing: 'Retrait…',
			action: '?/updatePublication',
			fields: { ...fieldsOf(next), reservationsTold: String(count) },
			onlyRead: true,
			done: (answer) => {
				reportOwnChange(publicationFormEl, { type: 'success', status: 200, location: '', data: answer });
				shown = saved = next;
			},
			again: ({ reservations }) => (typeof reservations === 'number' ? offlineQuestion(next, reservations) : undefined),
		};
	}

	async function askOffline(next: Choice, count: number) {
		shown = saved;
		question?.ask(offlineQuestion(next, count), await closeMenu());
	}

	// « Ajouter au Portfolio » (issue 080): a Portfolio-only Event that
	// isn't in it yet gets one main action — Public and Portfolio together
	// in one submission, with the same warnings confirmation as publishing.
	const addToPortfolio = () => choose({ visibility: 'public', isSpotlight: false, isPortfolio: true });

	const publish = sending({
		says: 'button',
		before: ({ formData }) => {
			for (const [name, value] of Object.entries(fieldsOf(sent))) formData.set(name, value);
		},
		answered: async (result) => {
			reportOwnChange(publicationFormEl, result);
			// Reservations came in since the page was read: the question they call for.
			const count = result.type === 'failure' ? result.data?.reservations : undefined;
			if (typeof count === 'number') {
				saving = false;
				await askOffline(sent, count);
				return;
			}
			// No form passed: this save is not the save controller's to hear.
			const ok = await handleTabResult(result, toast, 'Publication enregistrée', undefined, undefined, false, 'button');
			if (ok) saved = sent;
			saving = false;
			// The choice made meanwhile goes now; else follow what the server holds,
			// not what was clicked.
			if (!same(shown, sent)) await proceed(shown);
			else shown = saved;
			// « Publier » goes once the Event is online, and may have had the keyboard.
			await tick();
			if (document.activeElement === document.body && saved.visibility !== 'draft') pill?.focus({ preventScroll: true });
		},
	});

	function publishAnyway() {
		publishDialogOpen = false;
		if (toPublish) send(toPublish);
	}

	function cancelPublish() {
		publishDialogOpen = false;
	}
</script>

{#snippet choices()}
	<div role="radiogroup" aria-label="Visibilité" class="flex flex-col divide-y divide-border-card border border-border-input rounded-md">
		{#each VISIBILITIES as option, i (option)}
			<button
				bind:this={radios[i]}
				type="button"
				role="radio"
				aria-checked={shown.visibility === option}
				aria-labelledby="{uid}-{option}"
				aria-describedby="{uid}-{option}-hint"
				tabindex={shown.visibility === option ? 0 : -1}
				onclick={() => choose({ ...shown, visibility: option })}
				onkeydown={(keyEvent) => moveInChoices(keyEvent, i)}
				class="flex items-start gap-3 min-h-11 px-3 py-2 text-left cursor-pointer hover:bg-muted transition-colors first:rounded-t-md last:rounded-b-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground {shown.visibility === option ? 'bg-muted' : ''}"
			>
				<span aria-hidden="true" class="mt-1 size-3.5 shrink-0 rounded-full border {shown.visibility === option ? 'border-4 border-foreground' : 'border-border-input'}"></span>
				<span>
					<span id="{uid}-{option}" class="block text-sm font-medium text-foreground">{VISIBILITY_LABELS[option]}</span>
					<span id="{uid}-{option}-hint" class="block text-xs text-foreground-alt">{VISIBILITY_HINTS[option]}</span>
				</span>
			</button>
		{/each}
	</div>
{/snippet}

{#snippet toggles()}
	<!-- Spotlight Status (amber) -->
	<div>
		<label
			for="{uid}-isSpotlight"
			class="flex max-sm:min-h-11 items-center gap-2 text-sm text-amber-900 dark:text-amber-200 cursor-pointer"
		>
			<input
				id="{uid}-isSpotlight"
				type="checkbox"
				checked={shown.isSpotlight}
				disabled={!spotlightAllowed}
				onchange={(change) => choose({ ...shown, isSpotlight: change.currentTarget.checked })}
				aria-describedby={replaced && !shown.isSpotlight ? `${uid}-replaces` : undefined}
				class="w-4 h-4 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800 rounded focus:ring-amber-900 disabled:opacity-50"
			/>
			<Sparkles size={14} aria-hidden="true" class="text-amber-700 dark:text-amber-300" />
			<span>À la une</span>
			{#if !spotlightAllowed}
				<span class="text-amber-700 dark:text-amber-300">(public seulement)</span>
			{/if}
		</label>
		{#if replaced}
			<p id="{uid}-replaces" class="pl-6 text-xs text-foreground-alt {shown.isSpotlight ? 'invisible' : ''}">Remplacera {replaced}.</p>
		{/if}
	</div>
	<!-- Portfolio Status (indigo) -->
	<label
		for="{uid}-isPortfolio"
		class="flex max-sm:min-h-11 items-center gap-2 text-sm text-indigo-900 dark:text-indigo-200 cursor-pointer"
	>
		<input
			id="{uid}-isPortfolio"
			type="checkbox"
			checked={shown.isPortfolio}
			disabled={!portfolioJoinable}
			onchange={(change) => choose({ ...shown, isPortfolio: change.currentTarget.checked })}
			class="w-4 h-4 text-indigo-900 dark:text-indigo-200 border-indigo-300 dark:border-indigo-800 rounded focus:ring-indigo-900 disabled:opacity-50"
		/>
		<LayoutGrid size={14} aria-hidden="true" class="text-indigo-500" />
		<span>Portfolio</span>
		{#if !portfolioJoinable}
			<span class="text-indigo-600 dark:text-indigo-300">(après la dernière séance)</span>
		{/if}
	</label>
{/snippet}

<!-- The control's state, not the DOM, decides what is posted (see
     `publish`), so the form itself holds no field. -->
<form
	id="{uid}-publication"
	bind:this={publicationFormEl}
	method="POST"
	action="?/updatePublication"
	use:enhance={publish.enhance}
	data-editor-skip
	hidden
></form>

<div bind:this={group} class="flex items-center gap-2">
	{#if event.visibility === 'draft'}
		<!-- On a phone it stands alone: « Brouillon » is said under the title. -->
		<button
			bind:this={publishButton}
			type="button"
			data-publishes
			aria-haspopup="dialog"
			aria-expanded={open}
			onclick={() => publishFrom(publishButton!)}
			class="px-4 py-1.5 min-h-10 lg:min-h-12 lg:px-6 lg:text-base rounded-full border border-foreground bg-foreground text-background text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
		>
			{portfolioOnly ? 'Mettre en ligne' : 'Publier'}
		</button>
	{/if}

	<!-- The status pill; the controls open in a popover. -->
	<Popover.Root bind:open>
		<Popover.Trigger
			bind:ref={pill}
			data-publishes
			onclick={() => (openedBy = null)}
			class="{event.visibility === 'draft' ? 'max-lg:hidden' : ''} inline-flex items-center gap-1.5 px-3 lg:px-4 py-1.5 max-sm:min-h-11 lg:min-h-12 rounded-full border border-border-input bg-background text-sm font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
			title="Publication — modifier la visibilité, la mise à la une, le Portfolio"
			aria-describedby="{uid}-opens"
		>
			<span
				aria-hidden="true"
				class="inline-block size-2 rounded-full {shown.visibility === 'public' ? 'bg-green-600' : shown.visibility === 'private' ? 'bg-amber-500' : 'bg-muted-foreground/50'}"
			></span>
			{VISIBILITY_LABELS[shown.visibility]}
			{#if spotlightAllowed && shown.isSpotlight}<Sparkles size={13} aria-hidden="true" class="text-amber-700 dark:text-amber-400" aria-label="À la une" />{/if}
			{#if shown.isPortfolio}<LayoutGrid size={13} aria-hidden="true" class="text-indigo-500" aria-label="Portfolio" />{/if}
			{#if saving}<span class="text-xs text-muted-foreground" aria-live="polite">…</span>{/if}
			{#if event.visibility !== 'draft'}<ChevronDown size={14} aria-hidden="true" class="text-foreground-alt" />{/if}
		</Popover.Trigger>
		<span id="{uid}-opens" class="sr-only">Ouvre le menu de publication</span>
		<Popover.Portal>
			<Popover.Content
				customAnchor={group}
				side="bottom"
				align="end"
				sideOffset={8}
				collisionPadding={16}
				role="dialog"
				aria-label="Publication"
				onOpenAutoFocus={(opening) => {
					opening.preventDefault();
					asking = false;
					radios[VISIBILITIES.indexOf(shown.visibility)]?.focus();
				}}
				onCloseAutoFocus={(closing) => {
					closing.preventDefault();
					if (!asking) backToButton();
				}}
				onInteractOutside={(outside) => {
					// « Publier » and the label open and close the menu themselves.
					if ((outside.target as Element | null)?.closest('[data-publishes]')) outside.preventDefault();
				}}
				class="back-office z-[10000] w-[min(26rem,calc(100vw-2rem))] max-h-[80vh] overflow-y-auto border border-border-input rounded-lg p-4 bg-background shadow-lg"
			>
				<p class="text-base font-semibold text-foreground mb-1">
					Publication
					{#if saving}
						<span class="text-sm font-normal text-muted-foreground" aria-live="polite">— enregistrement…</span>
					{/if}
				</p>
				<p class="text-xs text-muted-foreground mb-3">
					Chaque choix s’enregistre à l’instant, indépendamment du reste de l’événement.
				</p>
				<div class="flex flex-col gap-3">
					{#if portfolioOnly && !shown.isPortfolio}
						<!-- One main action (issue 080): Public and Portfolio in one
						     submission; the controls below stay for other choices. -->
						<button
							type="button"
							onclick={addToPortfolio}
							disabled={saving || !portfolioJoinable}
							class="disabled:opacity-50 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 border border-indigo-600 rounded-lg hover:bg-indigo-700 hover:border-indigo-700 transition-colors cursor-pointer"
						>
							<LayoutGrid size={15} aria-hidden="true" />
							Ajouter au Portfolio
						</button>
					{/if}
					{@render choices()}
					<div class="flex flex-col gap-2">
						{@render toggles()}
					</div>
					{#if !portfolioJoinable}
						<p class="text-xs text-muted-foreground">
							{#if lastSeatingStart}
								Un événement ne rejoint le Portfolio qu’une fois sa dernière séance commencée, prévue le {longDate(lastSeatingStart, event?.timeZone ?? PARIS)}.
							{:else}
								Un événement ne rejoint le Portfolio qu’une fois sa dernière séance commencée ; celui-ci n’a pas encore de séance.
							{/if}
						</p>
					{/if}
				</div>
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
</div>

<Question bind:this={question} />

<!-- Publishing confirmation (issue 038, ADR 0008): leaving Brouillon with
     points missing shows them here; the Admin decides (ADR 0008). -->
<Modal
	bind:isOpen={publishDialogOpen}
	title="Publier cet événement ?"
	description="Avant de quitter le brouillon, il reste des points à vérifier :"
>
	<ul class="my-2 space-y-1.5 text-sm text-foreground-alt list-disc pl-5">
		{#each warnings as warning, i (i)}
			<li>{warning.message}{#if warning.detail}{' · '}{warning.detail}{/if}</li>
		{/each}
	</ul>
	<p class="text-sm text-muted-foreground">
		Publier reste possible : rien n’est bloquant, la décision vous appartient.
	</p>
	<div class="flex justify-end gap-3 mt-4">
		<button
			type="button"
			onclick={cancelPublish}
			class="px-4 py-2 text-sm font-medium text-foreground-alt bg-background border border-border-card rounded-lg hover:bg-surface transition-colors"
		>
			Annuler
		</button>
		<button
			type="button"
			onclick={publishAnyway}
			class="px-4 py-2 text-sm font-medium text-background bg-foreground rounded-lg hover:opacity-90 transition-colors"
		>
			Publier quand même
		</button>
	</div>
</Modal>
