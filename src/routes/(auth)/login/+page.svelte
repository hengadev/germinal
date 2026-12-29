<script lang="ts">
	import { enhance } from '$app/forms';
	import { AlertCircle, Clock, Eye, EyeOff } from '@lucide/svelte';
	import type { PageData } from './$types';
	import { t } from 'svelte-i18n';
	import InstallCard from '#lib/components/install/InstallCard.svelte';
	import IOSInstallSheet from '#lib/components/install/IOSInstallSheet.svelte';

	let { data, form }: { data: PageData; form: import('./$types').ActionData } = $props();
	// Only the 429 failure carries rateLimited.
	const rateLimited = $derived(form != null && 'rateLimited' in form && form.rateLimited === true);

	let showPassword = $state(false);
</script>

<svelte:head>
	<title>{$t('admin.login.pageTitle')}</title>
	<meta
		name="description"
		content={$t('admin.login.metaDescription')}
	/>
</svelte:head>

<div class="min-h-screen flex items-center justify-center px-4">
	<div class="max-w-md w-full">
		<div class="text-center mb-12">
			<h1 class="text-4xl font-bold mb-4">{$t('admin.login.title')}</h1>
			<p class="text-muted-foreground">
				{$t('admin.login.description')}
			</p>
		</div>

		<form method="POST" use:enhance class="space-y-6">
			{#if form?.error}
				<div class="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg flex items-start gap-3">
					<AlertCircle size={20} class="shrink-0 mt-0.5" />
					<p class="text-sm">{'deactivated' in form ? form.error : $t('admin.login.invalidCredentials')}</p>
				</div>
			{:else if data.notSaved || data.sessionExpired}
				<!-- Here from the start: it moves nothing while someone types. -->
				<div class="bg-muted border border-border-card text-foreground px-4 py-3 rounded-lg flex items-start gap-3">
					<Clock size={20} class="shrink-0 mt-0.5" aria-hidden="true" />
					<p class="text-sm">{$t(data.notSaved ? 'admin.login.notSaved' : 'admin.login.sessionExpired')}</p>
				</div>
			{/if}

			<div class="space-y-4">
				<div>
					<label for="email" class="block text-sm font-medium text-foreground-alt mb-2">
						{$t('admin.login.email')}
					</label>
					<input
						id="email"
						name="email"
						type="email"
					 autocomplete="email"
						required
						placeholder="you@example.com"
						class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
					/>
				</div>

				<div>
					<label for="password" class="block text-sm font-medium text-foreground-alt mb-2">
						{$t('admin.login.password')}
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
							aria-label={showPassword ? $t('admin.login.hidePassword') : $t('admin.login.showPassword')}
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

			<button
				type="submit"
				disabled={rateLimited}
				class="w-full bg-foreground text-background py-3 px-4 rounded-lg hover:bg-foreground/80 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-foreground"
			>
				{rateLimited ? $t('admin.login.rateLimited') : $t('admin.login.signIn')}
			</button>
		</form>

		<p class="mt-4 text-center">
			<a href="/forgot-password" class="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline underline-offset-4 hover:no-underline">Mot de passe oublié ?</a>
		</p>

		{#if data.showMockCredentials && data.mockCredentials.length > 0}
			<div class="mt-6 text-center text-sm text-muted-foreground">
				<p>{$t('admin.login.mockCredentials')}</p>
				{#each data.mockCredentials as cred}
					<p class="font-mono mt-1">[{cred.role}] {cred.email} / {$t('admin.login.mockPasswordHint')}</p>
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
