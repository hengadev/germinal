<script lang="ts">
	import { ArrowLeft } from '@lucide/svelte';
	import PasswordForm from '#lib/components/ui/PasswordForm.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const toast = getToastContext();
</script>

<svelte:head>
	<title>Changer le mot de passe | Tableau de bord Admin</title>
</svelte:head>

<div class="min-h-screen bg-muted">
	<nav class="bg-background border-b border-border-card">
		<div class="container mx-auto px-4">
			<div class="flex items-center h-16">
				<a
					href="/admin"
					class="flex items-center gap-2 text-foreground-alt hover:text-foreground transition-colors"
				>
					<ArrowLeft size={20} />
					<span>Retour au Tableau de Bord</span>
				</a>
			</div>
		</div>
	</nav>

	<main class="container mx-auto px-4 py-12">
		<div class="max-w-md mx-auto">
			<div class="bg-background rounded-lg border border-border-card p-8">
				<h1 class="text-2xl font-bold mb-6">Changer le mot de passe</h1>

				<div class="mb-6 p-4 bg-muted rounded-lg">
					<p class="text-sm text-foreground-alt">
						<strong>Email :</strong> {data.user?.email}
					</p>
				</div>

				<PasswordForm
					{form}
					askCurrent
					action="Mettre à jour le mot de passe"
					onsaved={(message) => toast.success('Succès', message)}
				/>
			</div>
		</div>
	</main>
</div>
