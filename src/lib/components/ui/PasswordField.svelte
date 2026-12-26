<!--
	A password, with the button that shows it. The line below keeps its place,
	even empty, with room for two rows: a reason that comes or goes moves nothing.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Eye, EyeOff } from '@lucide/svelte';

	interface Props {
		name: string;
		label: string;
		value: string;
		autocomplete: 'current-password' | 'new-password';
		/** Why what was typed is refused. */
		problem?: string;
		oninput?: () => void;
		/** What the line says when nothing is wrong. */
		children?: Snippet;
	}

	let { name, label, value = $bindable(), autocomplete, problem, oninput, children }: Props = $props();

	const uid = $props.id();
	let shown = $state(false);
</script>

<div>
	<label for={uid} class="block text-sm font-medium text-foreground-alt mb-2">{label}</label>
	<div class="relative">
		<!-- Shown, a password is plain text: a phone must neither correct it nor add a capital. -->
		<input
			id={uid}
			{name}
			type={shown ? 'text' : 'password'}
			bind:value
			{oninput}
			{autocomplete}
			autocapitalize="off"
			autocorrect="off"
			spellcheck="false"
			required
			placeholder="••••••••"
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby="{uid}-line"
			class="w-full px-4 py-3 pr-12 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent aria-invalid:border-red-600 aria-invalid:focus:ring-red-600 dark:aria-invalid:border-red-400 dark:aria-invalid:focus:ring-red-400"
		/>
		<button
			type="button"
			onclick={() => (shown = !shown)}
			class="absolute inset-y-0 right-0 w-12 flex items-center justify-center text-muted-foreground hover:text-foreground-alt transition-colors"
			aria-label={shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
		>
			{#if shown}
				<EyeOff size={20} />
			{:else}
				<Eye size={20} />
			{/if}
		</button>
	</div>
	<p id="{uid}-line" class="mt-1 min-h-8 text-sm leading-4 text-foreground-alt">
		{#if problem}
			<span role="alert" class="text-red-700 dark:text-red-300">{problem}</span>
		{:else}
			{@render children?.()}
		{/if}
	</p>
</div>
