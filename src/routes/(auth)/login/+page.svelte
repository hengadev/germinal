<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { AlertCircle, Clock, Eye, EyeOff } from '@lucide/svelte';
	import type { PageData } from './$types';
	import AppName from '#lib/components/AppName.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import InstallCard from '#lib/components/install/InstallCard.svelte';
	import IOSInstallSheet from '#lib/components/install/IOSInstallSheet.svelte';
	import { tooManyAttempts } from '#lib/utils/login-refusals.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';

	let { data, form }: { data: PageData; form: import('./$types').ActionData } = $props();

	let showPassword = $state(false);

	// A refusal that a try without an answer has taken the place of: it does not come back while
	// the next one is on its way.
	let replaced = $state.raw<unknown>(null);

	const login = sending({
		says: 'button',
		inPage: true,
		failed: (_, answered) => {
			if (!answered) replaced = form;
			// Past the limit, the countdown says it, and takes it away once the wait is over.
			return answered?.retryAfterSeconds !== undefined;
		}
	});

	/** Why the server refused; only past the limit does it say how long to wait. */
	const answer = $derived(form as { error?: string; retryAfterSeconds?: number } | null);

	/** What is left before the next attempt, as the server last said it. An object: the same
	 * figure said twice still leads to the next question. */
	let wait = $derived({ seconds: (answer ? answer.retryAfterSeconds : data.wait) ?? 0 });

	// Without its script, the page could never free a locked button.
	let drawn = $state(false);
	onMount(() => {
		drawn = true;
	});

	const ASK_EVERY = 10;

	/** Asks the server how long is left. `counted`: the seconds that have gone by, for when it
	 * cannot be asked: the button is never left locked. */
	async function askHowLong(counted = 0) {
		const known = wait;
		const answer = await fetch('/login/wait', { cache: 'no-store', signal: AbortSignal.timeout(8_000) })
			.then((response) => (response.ok ? response.json() : null))
			.catch(() => null);
		// Another answer has come meanwhile: it is the newer one.
		if (wait !== known) return;
		if (typeof answer?.seconds === 'number') wait = { seconds: answer.seconds };
		else if (counted) wait = { seconds: Math.max(0, known.seconds - counted) };
	}

	// Asked again and again rather than counted here: a computer that sleeps stops its timers,
	// and someone who signs in from the same connection ends the wait for all.
	$effect(() => {
		if (wait.seconds <= 0) return;
		const next = Math.min(wait.seconds, ASK_EVERY);
		const timer = setTimeout(() => askHowLong(next), next * 1000);
		return () => clearTimeout(timer);
	});

	/** Back in front of someone: asked at once. */
	function wake() {
		if (wait.seconds > 0 && document.visibilityState === 'visible') askHowLong();
	}

	const refusal = $derived(
		wait.seconds > 0
			? tooManyAttempts(wait.seconds)
			: (login.problem?.text ?? (form === replaced || answer?.retryAfterSeconds !== undefined ? '' : (answer?.error ?? '')))
	);
</script>

<svelte:head>
	<title>Connexion | Germinal</title>
	<meta name="description" content="Connectez-vous à votre compte Germinal" />
</svelte:head>

<svelte:window onpageshow={wake} onfocus={wake} ononline={wake} />
<svelte:document onvisibilitychange={wake} />

<div class="min-h-screen flex items-center justify-center px-4 py-8">
	<div class="max-w-md w-full">
		<div class="text-center mb-4">
			<!-- The app of this address: each has its login. -->
			<AppName app={data.isAdminDomain ? 'admin' : 'staff'} class="justify-center mb-8" logo="h-8 w-[10.25rem]" small="text-base" />
			<h1 class="text-4xl font-bold mb-4">Se connecter</h1>
			<p class="text-foreground-alt">Entrez vos identifiants pour accéder à votre tableau de bord</p>
		</div>

		<!-- One place for what there is to say, kept from the start: nothing moves when it comes.
		     The word of an ended session, there when the page opens, gives way to a refusal. -->
		<div class="mb-4 grid">
			{#if data.notSaved || data.sessionExpired}
				<div
					class="[grid-area:1/1] self-end bg-muted border border-border-card text-foreground px-4 py-3 rounded-lg flex items-start gap-3"
					style:visibility={refusal ? 'hidden' : null}
				>
					<Clock size={20} class="shrink-0 mt-0.5" aria-hidden="true" />
					<p class="text-sm">
						{data.notSaved
							? 'Votre session avait expiré : votre dernière action n’a pas été enregistrée. Reconnectez-vous, puis recommencez.'
							: 'Votre session a expiré. Reconnectez-vous pour continuer.'}
					</p>
				</div>
			{/if}
			<div role="alert" class="[grid-area:1/1] flex min-h-22 flex-col justify-end">
				{#if refusal}
					<!-- A new one at each answer: the same words are read out again. -->
					{#key login.problem ?? form}
						<div class="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 px-4 py-3 rounded-lg flex items-start gap-3">
							<AlertCircle size={20} class="shrink-0 mt-0.5" aria-hidden="true" />
							<p class="text-sm">{refusal}</p>
						</div>
					{/key}
				{/if}
			</div>
		</div>

		<form method="POST" use:enhance={login.enhance} class="space-y-6">
			<div class="space-y-4">
				<div>
					<label for="email" class="block text-sm font-medium text-foreground-alt mb-2">
						Adresse email
					</label>
					<input
						id="email"
						name="email"
						type="email"
						autocomplete="email"
						required
						placeholder="vous@exemple.fr"
						class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
					/>
				</div>

				<div>
					<label for="password" class="block text-sm font-medium text-foreground-alt mb-2">
						Mot de passe
					</label>
					<div class="relative">
						<input
							id="password"
							name="password"
							type={showPassword ? 'text' : 'password'}
							autocomplete="current-password"
							required
							placeholder="••••••••"
							class="w-full px-4 py-3 pr-12 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
						/>
						<button
							type="button"
							onclick={() => (showPassword = !showPassword)}
							class="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground-alt transition-colors"
							aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
						>
							{#if showPassword}
								<EyeOff size={20} />
							{:else}
								<Eye size={20} />
							{/if}
						</button>
					</div>
				</div>
			</div>

			<SendButton
				busy={login.busy}
				doing="Connexion…"
				disabled={drawn && wait.seconds > 0}
				class="w-full bg-foreground text-background py-3 px-4 rounded-lg hover:bg-foreground/80 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors disabled:hover:bg-foreground"
			>
				Se connecter
			</SendButton>
		</form>

		<p class="mt-4 text-center">
			<a href="/forgot-password" class="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline underline-offset-4 hover:no-underline">Mot de passe oublié ?</a>
		</p>

		{#if data.showMockCredentials && data.mockCredentials.length > 0}
			<div class="mt-6 text-center text-sm text-muted-foreground">
				<p>Pour le développement, utilisez :</p>
				{#each data.mockCredentials as cred}
					<p class="font-mono mt-1">[{cred.role}] {cred.email} / (votre mot de passe)</p>
				{/each}
			</div>
		{/if}
	</div>
</div>

<!-- L'offre d'installation de l'app Admin (issue 075), sur le domaine admin. -->
{#if data.isAdminDomain}
	<InstallCard app="admin" bottomOffset="calc(1rem + env(safe-area-inset-bottom))" />
	<IOSInstallSheet app="admin" />
{/if}
