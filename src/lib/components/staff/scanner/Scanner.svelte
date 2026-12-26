<script lang="ts">
	/**
	 * L'onglet Scanner (issue 018) : le lecteur QR en continu, et pour
	 * chaque scan soit la fiche du groupe avec « Faire entrer », soit le
	 * refus en français. Noir et blanc, grandes cibles, comme Arrivées.
	 */
	import { tick } from 'svelte';
	import { Ban, Check, Search } from '@lucide/svelte';
	import QrScanner from '#lib/components/staff/QrScanner.svelte';
	import { parseTicketToken } from '#lib/staff/ticket-qr.ts';
	import { isAllIn, usedTicketMessage } from '#lib/components/staff/arrivees/helpers.ts';
	import ScanResult from './ScanResult.svelte';
	import { closeScanOverlay } from './scan-overlay.svelte';
	import { findPartyByHash, sha256Hex } from '#lib/staff/offline/snapshot-store.ts';
	import { onlineState, markOffline, markOnline } from '#lib/staff/offline/online-state.svelte.ts';
	import { withoutReload } from '#lib/pwa/new-version.svelte.ts';
	import { openPage } from '#lib/staff/offline/pages.ts';
	import { callAction } from '#lib/staff/call-action.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { ScanParty } from './types';

	let { eventId }: { eventId: string } = $props();

	const toast = getToastContext();

	type ScanOutcome =
		| { kind: 'party'; party: ScanParty; offline?: boolean }
		| { kind: 'refusal'; message: string };

	let result = $state<ScanOutcome | null>(null);
	let scanning = $state(false);
	let flash = $state('');
	let simulate = $state('');
	let flashTimer: ReturnType<typeof setTimeout> | null = null;

	// The camera keeps reading the Ticket still in front of it: the same one
	// is ignored for a few seconds, so a party just let in is not refused
	// as « déjà entré » the instant after.
	let lastToken = '';
	let lastAt = 0;

	// Issue 060 : hors ligne, le scan cherche le groupe dans la copie du
	// Jour stockée sur le téléphone (hachage Web Crypto, jamais le jeton).
	async function handleOfflineScan(token: string) {
		try {
			const party = await findPartyByHash(eventId, await sha256Hex(token));
			if (party && isAllIn(party)) {
				result = { kind: 'refusal', message: usedTicketMessage(party.guestName, party.quantity, party.enteredAt) };
			} else if (party) {
				result = { kind: 'party', party, offline: true };
			} else {
				result = { kind: 'refusal', message: 'Billet inconnu.' };
			}
		} catch {
			result = { kind: 'refusal', message: 'Billet inconnu.' };
		}
	}

	async function handleScan(rawToken: string) {
		const token = parseTicketToken(rawToken) ?? rawToken.trim();
		// A party on screen waits for its answer; a refusal gives way to the next Ticket.
		if (!token || scanning || result?.kind === 'party') return;
		if (token === lastToken && Date.now() - lastAt < 4000) return;
		lastToken = token;
		lastAt = Date.now();
		if (!onlineState.online) {
			scanning = true;
			try {
				await handleOfflineScan(token);
			} finally {
				scanning = false;
				simulate = '';
			}
			return;
		}
		scanning = true;
		try {
			const action = (await callAction(`/staff/events/${eventId}?/scan`, new URLSearchParams({ token }))) as {
				type: string;
				status?: number;
				data?: { scan?: { party: ScanParty }; scanRefusal?: string };
			};
			if (action.type === 'error' && !action.status) {
				// No answer: the phone's copy of the Day has one.
				markOffline();
				await handleOfflineScan(token);
				return;
			}
			markOnline();
			// The session has ended: the login page is open.
			if (action.type === 'redirect') return;
			if (action.type === 'success' && action.data?.scan) {
				result = { kind: 'party', party: action.data.scan.party };
			} else {
				result = { kind: 'refusal', message: action.data?.scanRefusal ?? 'Billet inconnu.' };
			}
		} finally {
			scanning = false;
			simulate = '';
		}
	}

	function checkedIn(guests: number) {
		result = null;
		lastAt = Date.now();
		flash = `${guests} ${guests === 1 ? 'personne entrée' : 'personnes entrées'}.`;
		if (flashTimer !== null) clearTimeout(flashTimer);
		flashTimer = setTimeout(() => (flash = ''), 2000);
	}

	async function searchByName() {
		result = null;
		// Without a network, the scanner stays: it reads the phone's copy of the Day.
		if (!(await withoutReload(() => openPage(`/staff/events/${eventId}?onglet=arrivees`, toast)))) return;
		closeScanOverlay();
		await tick();
		document.getElementById('arrivees-search')?.focus();
	}
</script>

<div class="mx-auto max-w-lg">
	{#if flash}
		<p
			class="mb-3 flex min-h-11 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-base font-semibold text-background"
			role="status"
		>
			<Check size={18} aria-hidden="true" />
			{flash}
		</p>
	{/if}

	{#if result?.kind === 'refusal'}
		<div class="mb-3 rounded-lg border-2 border-foreground bg-background p-4" role="status">
			<p class="flex items-center gap-2 text-base font-semibold text-foreground">
				<Ban size={18} aria-hidden="true" />
				{result.message}
			</p>
		</div>
	{/if}

	<QrScanner onScan={handleScan} />

	<!-- The party slides up over the camera, within thumb's reach. -->
	{#if result?.kind === 'party'}
		<ScanResult eventId={eventId} party={result.party} offline={result.offline ?? false} onDone={checkedIn} onDismiss={() => (result = null)} />
	{/if}

	<div class="mt-4 flex flex-col gap-3">
		<button
			type="button"
			onclick={searchByName}
			class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border-card bg-background px-4 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
		>
			<Search size={16} aria-hidden="true" />
			Chercher un nom
		</button>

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
					class="min-h-11 flex-1 rounded-lg border border-border-input bg-background px-3 text-base text-foreground focus:ring-2 focus:ring-foreground focus:outline-none"
				/>
				<button
					type="submit"
					disabled={scanning || result?.kind === 'party'}
					class="min-h-11 rounded-lg border border-border-card px-4 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
				>
					Simuler
				</button>
			</form>
		{/if}
	</div>
</div>
