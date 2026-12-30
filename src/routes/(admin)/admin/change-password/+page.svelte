<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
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
	<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
		<div class="max-w-md mx-auto">
			<BackLink href="/admin" />
			<div class="bg-background rounded-lg border border-border-card p-8">
				<h1 class="text-2xl font-semibold text-foreground mb-6">Changer le mot de passe</h1>

				<div class="mb-6 p-4 bg-muted rounded-lg">
					<p class="text-sm text-foreground-alt">
						<strong>Email :</strong> {data.user?.email}
					</p>
				</div>

				<PasswordForm
					{form}
					askCurrent
					action="Mettre à jour le mot de passe"
					onsaved={(message) => toast.success(message)}
				/>
			</div>
		</div>
	</div>
</div>
