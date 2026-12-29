<!--
	The name of Admin and of Staff, the same everywhere: the logo, then the app, small, on the
	baseline of the name. The size of the logo is given in both directions, so that nothing
	moves; it takes the colour of the theme.
-->
<script lang="ts">
	import Logo from '#lib/components/Logo.svelte';
	import type { BackOfficeApp } from '#lib/page-error.ts';

	let {
		app,
		logo = 'h-5 w-[6.4rem]',
		small = 'text-[13px]',
		class: look = ''
	}: {
		app: BackOfficeApp;
		/** The height and width of the logo, in the same proportion (403.2 by 78.7). */
		logo?: string;
		small?: string;
		class?: string;
	} = $props();
</script>

<p class="flex shrink-0 items-baseline gap-2.5 text-foreground {look}">
	<Logo class="{logo} shrink-0" />
	<span class="{small} font-medium leading-none text-foreground-alt">{app === 'admin' ? 'Admin' : 'Staff'}</span>
</p>
