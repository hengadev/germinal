<script lang="ts">
	import { CheckCircle2 } from '@lucide/svelte';
	import PasswordForm from '#lib/components/ui/PasswordForm.svelte';
	import ExpiredLink from '../../../ExpiredLink.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
	<title>Nouveau mot de passe · Germinal</title>
</svelte:head>

<div class="min-h-screen flex items-center justify-center bg-muted/30 py-12 px-4">
	<div class="max-w-md w-full">
		<div class="bg-background border border-border-card rounded-lg shadow-mini p-8">
			{#if form?.success}
				<h1 class="text-2xl font-bold text-foreground text-center text-balance mb-8">Définir votre mot de passe</h1>
				<div class="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-6 text-center">
					<CheckCircle2 class="w-12 h-12 text-green-700 dark:text-green-300 mx-auto mb-4" />
					<h2 class="text-lg font-semibold text-green-900 dark:text-green-200 mb-2">Mot de passe défini</h2>
					<p class="text-sm text-green-700 dark:text-green-300 mb-6">
						Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.
					</p>
					<a
						href={data.loginUrl}
						class="inline-flex items-center gap-2 px-4 py-2 bg-green-700 text-white rounded-lg hover:bg-green-800 transition-colors"
					>
						Se connecter
					</a>
				</div>
			{:else if !data.valid || form?.expired}
				<ExpiredLink askWho="un autre administrateur" loginUrl={data.loginUrl} />
			{:else}
				<div class="text-center mb-8">
					<h1 class="text-2xl font-bold text-foreground text-balance">Définir votre mot de passe</h1>
					<p class="text-foreground-alt mt-2 text-balance">Créez un nouveau mot de passe pour accéder au back-office admin</p>
				</div>
				<PasswordForm {form} action="Définir le mot de passe" />
				<p class="mt-6 text-xs text-center text-foreground-alt">Ce lien est valable {data.lasts} après son envoi.</p>
			{/if}
		</div>
	</div>
</div>
