<script lang="ts">
	import { enhance } from '$app/forms';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();

	// svelte-ignore state_referenced_locally (what the page opens with, without JavaScript)
	const send = sending({ says: 'button', reset: false, refused: form && 'error' in form ? form.error : undefined });
	const problem = $derived(send.refusalAt('email') ?? send.problem);

	let field: HTMLInputElement;
	$effect(() => {
		if (send.refusalAt('email')) field.focus();
	});
</script>

<svelte:head>
	<title>Mot de passe oublié | Germinal</title>
</svelte:head>

<div class="min-h-screen flex items-center justify-center px-4">
	<div class="max-w-md w-full">
		<div class="text-center mb-12">
			<h1 class="text-3xl sm:text-4xl font-bold mb-4 text-balance">Mot de passe oublié</h1>
			<p class="text-foreground-alt text-balance">Indiquez l’adresse de votre compte : vous y recevrez un lien pour choisir un mot de passe.</p>
		</div>

		<form method="POST" use:enhance={send.enhance} novalidate>
			<label for="email" class="block text-sm font-medium text-foreground-alt mb-2">Adresse email</label>
			<input
				bind:this={field}
				id="email"
				name="email"
				type="email"
				autocomplete="email"
				required
				aria-invalid={send.refusalAt('email') ? 'true' : undefined}
				aria-describedby="email-answer"
				class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
			/>
			<!-- The place of the answer, there from the start. -->
			<p id="email-answer" role="status" class="mt-2 mb-4 min-h-10 text-sm leading-5">
				{#if problem}
					<span class="text-red-700 dark:text-red-300">{problem.text}</span>
				{:else if form && 'sent' in form && !send.busy}
					<span class="text-foreground">{form.sent}</span>
				{/if}
			</p>
			<SendButton
				busy={send.busy}
				doing="Envoi…"
				class="w-full min-h-11 bg-foreground text-background py-3 px-4 rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors"
			>
				Recevoir un lien
			</SendButton>
		</form>

		<p class="mt-4 text-center">
			<a href="/login" class="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline underline-offset-4 hover:no-underline">Se connecter</a>
		</p>
	</div>
</div>
