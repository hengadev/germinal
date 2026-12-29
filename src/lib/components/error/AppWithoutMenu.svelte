<!--
	The error page of Admin and Staff when their menu cannot be shown: a page whose data
	never came, an address outside /admin and /staff, the login page. The logo leads, the
	app's name comes under it.
-->
<script lang="ts">
	import Logo from '#lib/components/Logo.svelte';
	import { adminDarkMode } from '#lib/stores/adminDarkMode.svelte.ts';
	import type { BackOfficeApp } from '#lib/page-error.ts';
	import BackOfficeError from './BackOfficeError.svelte';

	let { app }: { app: BackOfficeApp } = $props();

	// The app's layout took its dark theme away with it.
	$effect(() => {
		document.documentElement.classList.toggle('dark', adminDarkMode.get());
		return () => document.documentElement.classList.remove('dark');
	});
</script>

<main class="back-office flex min-h-dvh items-center justify-center bg-background px-4 py-12 text-foreground">
	<div class="w-full max-w-md">
		<div class="mb-10 text-center">
			<Logo class="mx-auto block h-7 w-auto" />
			<p class="mt-2 text-sm text-foreground-alt">{app === 'admin' ? 'Admin' : 'Staff'}</p>
		</div>
		<BackOfficeError {app} />
	</div>
</main>
