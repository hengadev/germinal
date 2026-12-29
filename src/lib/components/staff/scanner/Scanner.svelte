<script lang="ts">
	/**
	 * L'onglet Scanner (issue 018) : le lecteur QR en continu, et pour
	 * chaque scan soit la fiche du groupe avec « Faire entrer », soit le
	 * refus en français. Noir et blanc, grandes cibles, comme Arrivées.
	 */
	import { tick } from 'svelte';
	import { Ban, Check, LoaderCircle, Search } from '@lucide/svelte';
	import QrScanner from '#lib/components/staff/QrScanner.svelte';
	import { parseTicketToken } from '#lib/staff/ticket-qr.ts';
	import { isAllIn, usedTicketMessage } from '#lib/components/staff/arrivees/helpers.ts';
	import { hourOf, PARIS, wholeHours } from '#lib/utils/french-dates.ts';
	import ScanResult from './ScanResult.svelte';
	import { closeScanOverlay } from './scan-overlay.svelte';
	import { arrivalSentence } from '#lib/components/staff/arrivees/arrival-said.svelte.ts';
	import { findPartyByHash, getSnapshot, sha256Hex } from '#lib/staff/offline/snapshot-store.ts';
	import { withWaiting } from '#lib/staff/offline/arrival-queue.svelte.ts';
	import { onlineState, markOffline, markOnline } from '#lib/staff/offline/online-state.svelte.ts';
	import { withoutReload } from '#lib/pwa/new-version.svelte.ts';
	import { openPage } from '#lib/staff/offline/pages.ts';
	import { callAction } from '#lib/staff/call-action.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { ScanParty } from './types';

	let {
		eventId,
		copyOnly = false,
		onsearch,
		busy = $bindable(false)
	}: {
		eventId: string;
		/** On the page that opens without a network, no server is asked: the phone's copy answers. */
		copyOnly?: boolean;
		/** What « Chercher un nom » does on that page. */
		onsearch?: () => void;
		/** A Ticket is being read, or its party is on screen. */
		busy?: boolean;
	} = $props();

	const toast = getToastContext();

	/** What the scanner says, besides the party it has found. */
	type Notice = { kind: 'refusal' | 'entered' | 'unrecognized'; message: string; detail?: string; aloud?: string };

	let result = $state<{ party: ScanParty; offline?: boolean } | null>(null);
	let notice = $state<Notice | null>(null);
	let scanning = $state(false);
	let simulate = $state('');
	let flashTimer: ReturnType<typeof setTimeout> | null = null;

	$effect.pre(() => {
		busy = scanning || result !== null;
	});

	/** How long the server has to answer before the phone's copy does. */
	const PATIENCE_MS = 5000;

	const refuse = (message: string, detail?: string) => (notice = { kind: 'refusal', message, detail });
	const UNCHECKED = 'Pas de réseau : ce billet n’a pas pu être vérifié.';

	// Issue 060 : hors ligne, le scan cherche le groupe dans la copie du
	// Jour stockée sur le téléphone (hachage Web Crypto, jamais le jeton).
	async function handleOfflineScan(token: string) {
		try {
			const copy = await getSnapshot(eventId);
			const found = await findPartyByHash(eventId, await sha256Hex(token));
			const party = found && (await withWaiting(found, copy?.timeZone));
			if (party && isAllIn(party)) {
				const allIn = 'Tout le groupe est déjà entré.';
				const who = usedTicketMessage(party.guestName, party.quantity, party.enteredAt);
				refuse(allIn, who === allIn ? undefined : who);
			} else if (party) {
				result = { party, offline: true };
			} else if (copy) {
				// Another Event, another day, cancelled, booked since: the copy cannot tell.
				const taken = hourOf(new Date(copy.takenAt), copy.timeZone ?? PARIS);
				refuse(`Billet introuvable dans la copie de ${taken}. Cherchez le nom dans la liste.`);
			} else {
				refuse(UNCHECKED);
			}
		} catch {
			refuse(UNCHECKED);
		}
	}

	async function handleOnlineScan(token: string) {
		const patience = new AbortController();
		const timer = setTimeout(() => patience.abort(), PATIENCE_MS);
		const action = (await callAction(
			`/staff/events/${eventId}?/scan`,
			new URLSearchParams({ token }),
			patience.signal
		)) as {
			type: string;
			status?: number;
			data?: { scan?: { party: ScanParty }; scanRefusal?: string };
		};
		clearTimeout(timer);
		if (action.type === 'error' && !action.status) {
			// No answer, or none in time: the phone's copy of the Day has one.
			markOffline();
			await handleOfflineScan(token);
			return;
		}
		markOnline();
		// The session has ended: the login page is open.
		if (action.type === 'redirect') return;
		if (action.type === 'success' && action.data?.scan) {
			result = { party: action.data.scan.party };
		} else {
			refuse(action.data?.scanRefusal ?? 'Billet inconnu.');
		}
	}

	async function handleScan(rawToken: string) {
		const token = parseTicketToken(rawToken) ?? rawToken.trim();
		// A party on screen waits for its answer; a refusal gives way to the next Ticket.
		if (!token || scanning || result) return;
		notice = null;
		scanning = true;
		try {
			if (onlineState.online && !copyOnly) await handleOnlineScan(token);
			else await handleOfflineScan(token);
		} finally {
			scanning = false;
			simulate = '';
		}
	}

	function unrecognized() {
		if (!scanning && !result) notice = { kind: 'unrecognized', message: 'QR non reconnu' };
	}

	function checkedIn(guests: number) {
		const aloud = arrivalSentence(result?.party.guestName ?? 'Réservation', guests);
		result = null;
		notice = { kind: 'entered', message: `${guests} ${guests === 1 ? 'personne entrée' : 'personnes entrées'}.`, aloud };
		if (flashTimer !== null) clearTimeout(flashTimer);
		flashTimer = setTimeout(() => {
			if (notice?.kind === 'entered') notice = null;
		}, 2000);
	}

	async function searchByName() {
		result = null;
		notice = null;
		if (copyOnly) return onsearch?.();
		// Without a network, the scanner stays: it reads the phone's copy of the Day.
		if (!(await withoutReload(() => openPage(`/staff/events/${eventId}?onglet=arrivees`, toast)))) return;
		closeScanOverlay();
		await tick();
		document.getElementById('arrivees-search')?.focus();
	}
</script>

<div class="mx-auto max-w-lg">
	<!-- One place for all that the scanner says, kept from the start and tall enough for
	     its longest refusal: the camera never moves. -->
	<div class="mb-3 h-24 overflow-y-auto" role="status">
		{#if scanning}
			<p class="flex h-full items-center justify-center gap-2 text-base font-semibold text-foreground">
				<LoaderCircle size={18} class="shrink-0 animate-spin" aria-hidden="true" />
				Billet lu, vérification…
			</p>
		{:else if notice?.kind === 'entered'}
			<!-- What is seen is under the guest's sheet; what is heard names them. -->
			<p aria-hidden="true" class="flex min-h-full items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background">
				<Check size={18} class="shrink-0" aria-hidden="true" />
				{notice.message}
			</p>
		{:else if notice?.kind === 'refusal'}
			<p class="flex min-h-full items-center gap-2 rounded-lg border-2 border-foreground bg-background px-4 py-1 text-base leading-5 font-semibold text-foreground">
				<Ban size={18} class="shrink-0" aria-hidden="true" />
				<span class="min-w-0 break-words">
					{wholeHours(notice.message)}
					{#if notice.detail}<span class="block text-sm leading-5 font-medium">{wholeHours(notice.detail)}</span>{/if}
				</span>
			</p>
		{:else if notice}
			<p class="flex h-full items-center justify-center text-base font-medium text-amber-700 dark:text-amber-300">
				{notice.message}
			</p>
		{/if}
	</div>

	<QrScanner onScan={handleScan} onUnrecognized={unrecognized} paused={scanning || result !== null} />

	<!-- The party slides up over the camera, within thumb's reach. -->
	{#if result}
		<ScanResult eventId={eventId} party={result.party} offline={result.offline ?? false} onDone={checkedIn} onDismiss={() => (result = null)} />
	{/if}

	<div class="mt-4 flex flex-col gap-3">
		{#if !copyOnly || onsearch}
			<button
				data-scanner-search
				type="button"
				onclick={searchByName}
				class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border-card bg-background px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
			>
				<Search size={16} aria-hidden="true" />
				Chercher un nom
			</button>
		{/if}

		{#if import.meta.env.DEV}
			<!-- Développement seulement : essayer un scan sans caméra ni billet imprimé. -->
			<form
				class="flex gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					handleScan(simulate);
				}}
			>
				<input
					type="text"
					bind:value={simulate}
					placeholder="Simuler un scan : jeton ou lien /tickets/…"
					class="min-h-11 min-w-0 flex-1 rounded-lg border border-border-input bg-background px-3 text-base text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
				/>
				<button
					type="submit"
					disabled={scanning || result !== null}
					class="min-h-11 rounded-lg border border-border-card px-4 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
				>
					Simuler
				</button>
			</form>
		{/if}
	</div>

	<p class="sr-only" role="status">{notice?.kind === 'entered' ? notice.aloud : ''}</p>
</div>
