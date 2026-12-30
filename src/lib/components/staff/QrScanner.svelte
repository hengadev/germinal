<script lang="ts">
	import { onMount } from 'svelte';
	import { parseTicketToken } from '#lib/staff/ticket-qr.ts';
	import { ticketReader } from '#lib/staff/ticket-reader.ts';

	let {
		onScan,
		onUnrecognized,
		paused = false
	}: {
		onScan: (token: string) => void;
		/** A QR code that is no Ticket is in front of the camera. */
		onUnrecognized?: () => void;
		/** No Ticket is taken for now: one that is shown meanwhile is read once this ends. */
		paused?: boolean;
	} = $props();

	let videoEl = $state<HTMLVideoElement | null>(null);
	let error = $state<'permission' | 'no-camera' | 'insecure' | 'unknown' | null>(null);
	/** Without its reader, the camera shows the tickets and reads none of them. */
	let detector = $state.raw<Awaited<ReturnType<typeof ticketReader>> | null>(null);

	let stream: MediaStream | null = null;
	let timer: ReturnType<typeof setInterval> | null = null;

	// The Tickets already read that are still in front of the camera, each with the number
	// of pictures it has been missing from: a glare or a shake does not take it away.
	const inFront = new Map<string, number>();
	const GONE_AFTER = 4;

	/** A Ticket is read once, for as long as it stays there. */
	function read(codes: { rawValue: string }[]) {
		const seen = new Set<string>();
		for (const code of codes) {
			const token = parseTicketToken(code.rawValue);
			if (token === null) onUnrecognized?.();
			else seen.add(token);
		}
		for (const [token, missed] of inFront) {
			if (seen.has(token)) inFront.set(token, 0);
			else if (missed + 1 < GONE_AFTER) inFront.set(token, missed + 1);
			else inFront.delete(token);
		}
		for (const token of seen) {
			if (inFront.has(token) || paused) continue;
			inFront.set(token, 0);
			onScan(token);
		}
	}

	function stopCamera() {
		if (timer !== null) {
			clearInterval(timer);
			timer = null;
		}
		for (const track of stream?.getTracks() ?? []) track.stop();
		stream = null;
	}

	onMount(() => {
		const video = videoEl;

		if (!navigator.mediaDevices?.getUserMedia) {
			error = location.protocol === 'https:' || location.hostname === 'localhost' ? 'no-camera' : 'insecure';
			return;
		}
		if (!video) return;

		let closed = false;
		let retry: ReturnType<typeof setTimeout> | null = null;
		async function loadReader() {
			detector = await ticketReader().catch(() => null);
			if (!detector && !closed) retry = setTimeout(loadReader, 5000);
		}
		loadReader();

		// Started on mount, stopped when the page is hidden (screen locked, app
		// switched) and started again when it comes back.
		function startCamera() {
			if (!video) return;
			const cam = video;
			void navigator.mediaDevices
				.getUserMedia({ video: { facingMode: 'environment' } })
				.then((mediaStream) => {
					// Closed, hidden (or started twice) while the camera was opening: let go.
					if (closed || document.hidden || stream !== null) {
						for (const track of mediaStream.getTracks()) track.stop();
						return;
					}
					stream = mediaStream;
					cam.srcObject = mediaStream;
					void cam.play();

					timer = setInterval(async () => {
						if (!detector || document.hidden || cam.readyState < 2) return;
						try {
							read(await detector.detect(cam));
						} catch {
							// Transient decode errors are ignored; the loop keeps running.
						}
					}, 400);
				})
				.catch((e: unknown) => {
					if (e instanceof DOMException) {
						if (e.name === 'NotAllowedError') error = 'permission';
						else if (e.name === 'NotFoundError') error = 'no-camera';
						else error = 'unknown';
					} else {
						error = 'unknown';
					}
				});
		}
		startCamera();

		const onVisibility = () => {
			if (document.hidden) stopCamera();
			else if (stream === null && error === null) startCamera();
		};
		document.addEventListener('visibilitychange', onVisibility);

		return () => {
			closed = true;
			if (retry !== null) clearTimeout(retry);
			document.removeEventListener('visibilitychange', onVisibility);
			stopCamera();
		};
	});
</script>

{#if error === 'permission'}
	<div class="rounded-lg bg-red-50 dark:bg-red-950 p-4 text-sm text-red-700 dark:text-red-300">
		<p class="font-medium">Accès à la caméra refusé.</p>
		<p class="mt-1">
			Autorisez la caméra pour ce site&nbsp;: sur iPhone, Réglages &gt; Safari (ou Réglages &gt; Germinal
			Staff si l'app est installée) &gt; Caméra&nbsp;; sur Android, dans Chrome, menu ⋮ &gt; Informations sur
			le site &gt; Autorisations &gt; Caméra. Rechargez ensuite la page.
		</p>
	</div>
{:else if error === 'no-camera'}
	<div class="rounded-lg bg-red-50 dark:bg-red-950 p-4 text-sm text-red-700 dark:text-red-300">
		<p class="font-medium">Aucune caméra détectée sur cet appareil.</p>
	</div>
{:else if error === 'insecure'}
	<div class="rounded-lg bg-red-50 dark:bg-red-950 p-4 text-sm text-red-700 dark:text-red-300">
		<p class="font-medium">La caméra nécessite une connexion sécurisée (HTTPS).</p>
	</div>
{:else if error === 'unknown'}
	<div class="rounded-lg bg-red-50 dark:bg-red-950 p-4 text-sm text-red-700 dark:text-red-300">
		<p class="font-medium">Impossible de démarrer le scanner sur cet appareil.</p>
	</div>
{:else}
	<div class="relative">
		<video
			bind:this={videoEl}
			playsinline
			muted
			autoplay
			class="h-auto w-full rounded-lg bg-black"
		></video>
		<!-- Over the camera, of no use without its reader: nothing below moves. -->
		<div class="absolute inset-0" role="status">
			{#if !detector}
				<div class="flex size-full items-center justify-center rounded-lg bg-black px-6 text-center text-base text-balance text-white">
					<p>
						<span class="block font-semibold">Le lecteur de billets n’est pas encore chargé.</span>
						Cherchez le nom dans la liste.
					</p>
				</div>
			{/if}
		</div>
	</div>
{/if}
