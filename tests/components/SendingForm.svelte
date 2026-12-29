<!-- A form of the admin with a text and a button, sent as all of them are. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';

	let { onfetch, ...options }: Partial<Parameters<typeof sending>[0]> & { onfetch?: (answer: unknown) => void } = $props();

	const send = sending({ says: 'text', ...options });
	let name = $state('');
</script>

<form method="POST" action="?/save" use:enhance={send.enhance}>
	<label for="name">Nom</label>
	<input id="name" name="name" bind:value={name} />
	<p data-testid="field">{send.refusedAt('name')}</p>
	<SendButton busy={send.busy} doing="Enregistrement…">Enregistrer</SendButton>
	<SendProblem problem={send.problem} />
</form>

<SendButton type="button" busy={send.busy} doing="Envoi…" onclick={() => send.request('/api/x', { method: 'POST' }, (answer) => onfetch?.(answer))}>
	Envoyer
</SendButton>
