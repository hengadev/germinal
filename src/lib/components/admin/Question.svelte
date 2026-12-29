<script lang="ts" module>
	import type { Says } from '#lib/utils/sending.svelte.ts';

	export type Asked = {
		title: string;
		/** What it is about, and what cannot be undone. */
		text: string;
		/** The button, which names the action. */
		confirm: string;
		/** The button that goes back, when « Annuler » would read as the action itself. */
		back?: string;
		doing: string;
		says?: Says;
		/** Said by a toast when the server gives no words of its own. */
		saved?: string;
		/** Once it is done: what the page has left to do, with what the server answered. */
		done?: (answer: Record<string, any>) => unknown;
		/** Refused because what it said is no longer so: the question to ask in its place. */
		again?: (answer: Record<string, any>) => Asked | undefined;
		/** The page has words of its own for its `form`: it is read again without it, once `done` is over. */
		onlyRead?: boolean;
		/** Nothing is taken away: the button is not red. */
		plain?: boolean;
		/** It was not done, and the window says why: what the page says of it too. */
		failed?: () => void;
	} & (
		| { action: string; fields?: Record<string, string | string[]> }
		| {
				action?: undefined;
				request: [url: string, init: RequestInit];
				/** Even when it fails (500), the server says why in words for whoever reads the page. */
				saysWhy?: boolean;
		  }
	);
</script>

<script lang="ts">
	/**
	 * The one way to ask before an action. A page has one, and gives it what the row showed: the
	 * list may be read again meanwhile. It stays while the action is on its way, and when the
	 * action is refused or gets no answer, with the reason.
	 */
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { rowButton } from '#lib/actions/focus-back.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import SendButton from './SendButton.svelte';
	import SendProblem from './SendProblem.svelte';

	const toast = getToastContext();

	let isOpen = $state(false);
	let asked = $state.raw<Asked | null>(null);
	let goBack = () => {};

	/** What is left to do of the question that has been answered: another may be asked meanwhile. */
	let rest = async () => {};

	function done(answer: Record<string, any>) {
		const { message, success } = answer;
		const { done: then, saved = '', onlyRead = false } = asked!;
		const back = goBack;
		isOpen = false;
		toast.success('Succès', message ?? (typeof success === 'string' ? success : saved));
		rest = async () => {
			await then?.(answer);
			if (onlyRead) await refreshAll();
			await tick();
			if (!isOpen) back();
		};
		return !onlyRead;
	}

	const send = sending({
		says: () => asked?.says ?? 'button',
		reason: ({ error }, status) => (asked?.action !== undefined || asked?.saysWhy || status < 500 ? error : undefined),
		done,
		after: () => rest(),
		// Said all the same, under the new question.
		failed: (_problem, answer) => {
			asked?.failed?.();
			const next = answer && asked?.again?.(answer);
			if (next) asked = next;
		}
	});

	/** `from`: the button that asks, where the keyboard goes back. */
	export function ask(question: Asked, from: EventTarget | null) {
		asked = question;
		send.clear();
		if (from instanceof HTMLElement) {
			// Safari does not give a button the keyboard at a click.
			from.focus({ preventScroll: true });
			goBack = rowButton(from);
		}
		isOpen = true;
	}

	async function request() {
		if (!asked || asked.action !== undefined) return;
		const [url, init] = asked.request;
		await send.request(url, init, async (answer) => {
			done(answer);
			await rest();
		});
	}

	const look = $derived(
		`px-6 py-2.5 min-h-11 rounded-lg transition-colors font-medium ${
			asked?.plain ? 'bg-foreground text-background hover:opacity-90' : 'bg-red-600 text-white hover:bg-red-700'
		}`
	);
</script>

{#snippet buttons(type: 'submit' | 'button')}
	<div class="flex flex-wrap justify-end gap-3 mt-6">
		<button
			type="button"
			onclick={() => (isOpen = false)}
			disabled={send.busy}
			class="px-6 py-2.5 min-h-11 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium disabled:cursor-not-allowed disabled:opacity-50"
		>
			{asked!.back ?? 'Annuler'}
		</button>
		<SendButton {type} busy={send.busy} doing={asked!.doing} onclick={type === 'button' ? request : undefined} class={look}>
			{asked!.confirm}
		</SendButton>
	</div>
{/snippet}

<Modal bind:isOpen title={asked?.title} description={asked?.text} held={send.busy}>
	{#if asked?.action !== undefined}
		<form method="POST" action={asked.action} use:enhance={send.enhance}>
			{#each Object.entries(asked.fields ?? {}) as [name, value] (name)}
				{#each [value].flat() as one (one)}
					<input type="hidden" {name} value={one} />
				{/each}
			{/each}
			{@render buttons('submit')}
		</form>
	{:else if asked}
		{@render buttons('button')}
	{/if}
	<SendProblem problem={send.problem} />
</Modal>
