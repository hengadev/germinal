<script lang="ts">
	/**
	 * The whole of an email, as its reader sees it: asked of the server when the window opens, and
	 * drawn in a frame where nothing of it runs (`email-preview.ts`).
	 */
	import ListNotLoaded from '#lib/components/admin/ListNotLoaded.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { emailPreview } from '#lib/utils/email-preview.ts';
	import { readList } from '#lib/utils/read-list.ts';

	type Shown = { id: string; subject: string; under: string };
	type Body = { html: string; text: string };

	let email = $state.raw<Shown | null>(null);
	/** Undefined while it is on its way, null when it could not be read. */
	let body = $state.raw<Body | null>();
	let isOpen = $state(false);
	let frame = $state<HTMLIFrameElement>();

	async function read() {
		const { id } = email!;
		const answer = await readList<Body>(`/api/admin/emails/${id}`);
		// Another one may have been opened meanwhile.
		if (email?.id === id) body = answer;
	}

	export function see(what: Shown, from: HTMLElement) {
		email = what;
		body = undefined;
		// Safari does not give a button the keyboard at a click.
		from.focus({ preventScroll: true });
		isOpen = true;
		void read();
	}

	/** A click in the email takes the keyboard into the frame, where Escape closes nothing. */
	function keepKeyboard() {
		setTimeout(() => {
			if (frame && document.activeElement === frame) frame.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
		});
	}
</script>

<svelte:window onblur={keepKeyboard} />

<Modal bind:isOpen title={email?.subject} description={email?.under} wide>
	<!-- As high before the email as with it, and « Fermer » in sight on a small phone. -->
	<div class="h-[min(55dvh,calc(100dvh-22rem))] overflow-hidden rounded-lg border border-border-card {body?.html ? 'bg-white' : 'bg-muted'}">
		{#if body?.html}
			<iframe
				bind:this={frame}
				sandbox=""
				srcdoc={emailPreview(body.html)}
				title="Email « {email?.subject} »"
				tabindex="-1"
				referrerpolicy="no-referrer"
				class="block size-full border-0 scheme-light"
			></iframe>
		{:else if body}
			{@render written(body.text, 'h-full overflow-y-auto')}
		{:else if body === null}
			<ListNotLoaded text="L’email n’a pas pu être chargé." retry={read} class="p-4" />
		{:else}
			<p class="p-4 text-sm text-foreground-alt" role="status">Chargement…</p>
		{/if}
	</div>
	<div class="mt-3 flex flex-wrap items-start justify-between gap-3">
		<!-- For whoever reads with the keyboard alone: the frame above does not take it. -->
		<details class="min-w-0 flex-1 basis-36 text-sm max-sm:open:basis-full {body?.html && body.text ? '' : 'invisible'}">
			<summary class="flex min-h-11 cursor-pointer items-center font-medium text-foreground-alt">Version texte</summary>
			{@render written(body?.text ?? '', 'rounded-lg border border-border-card bg-muted')}
		</details>
		<button
			type="button"
			onclick={() => (isOpen = false)}
			class="ml-auto min-h-11 rounded-lg border border-border-input px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
		>
			Fermer
		</button>
	</div>
</Modal>

{#snippet written(text: string, look: string)}
	<p class="p-4 text-sm break-words whitespace-pre-wrap text-foreground {look}">{text}</p>
{/snippet}
