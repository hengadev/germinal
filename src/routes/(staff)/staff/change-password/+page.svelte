<script lang="ts">
	import PasswordForm from '#lib/components/ui/PasswordForm.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { sayNoNetwork, serverAnswers } from '#lib/staff/offline/pages.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const toast = getToastContext();
</script>

<svelte:head>
	<title>Changer le mot de passe | Portail Staff</title>
</svelte:head>

<div class="container mx-auto px-4 py-8 lg:py-12">
	<div class="max-w-md mx-auto">
		<div class="bg-background rounded-lg border border-border-card p-8">
			<h1 class="text-2xl font-bold mb-6">Changer le mot de passe</h1>

			<div class="mb-6 p-4 bg-muted rounded-lg">
				<p class="text-sm text-foreground-alt">
					<strong>Email :</strong> {data.user.email}
				</p>
			</div>

			<PasswordForm
				{form}
				askCurrent
				action="Mettre à jour le mot de passe"
				onsaved={(message) => toast.success('Succès', message)}
			/>
		</div>

		<!-- Sur téléphone, la déconnexion vit ici (la barre latérale l'offre sur ordinateur). -->
		<form
			method="POST"
			action="/logout"
			class="lg:hidden mt-6"
			onsubmit={async (event) => {
				event.preventDefault();
				const form = event.currentTarget;
				if (await serverAnswers()) form.submit();
				else sayNoNetwork(toast);
			}}
		>
			<button
				type="submit"
				class="w-full py-3 px-4 text-sm text-red-600 border border-border-card rounded-lg hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors"
			>
				Déconnexion
			</button>
		</form>
	</div>
</div>
