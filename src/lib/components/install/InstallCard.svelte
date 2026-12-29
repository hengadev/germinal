<script lang="ts">
	/**
	 * L'offre d'installation : un bloc de la première page de chaque app, après le reste, jamais
	 * par-dessus. Sur Android quand le navigateur a fourni son invite, sur iPhone pour ouvrir la
	 * feuille « Partager → Sur l'écran d'accueil ». Écartée pour 14 jours. La mise en page a
	 * démarré la détection (`initInstall`) et porte la feuille.
	 */
	import { onMount } from 'svelte';
	import { slide } from 'svelte/transition';
	import { motion } from '#lib/components/staff/motion.ts';
	import {
		installOffer,
		isInstallDismissed,
		dismissInstall,
		canOfferInstall,
		openInstall
	} from './install-prompt.svelte';

	let { app, class: place = 'mt-8' }: { app: 'staff' | 'admin'; class?: string } = $props();

	const appLabel = $derived(app === 'admin' ? "l'app Admin" : "l'app Staff");
	let putOff = $state(false);
	const visible = $derived(!putOff && canOfferInstall() && !isInstallDismissed());
	// L'icône que le téléphone posera sur l'écran d'accueil : celle de la page,
	// choisie par le serveur selon l'app et l'environnement (site-head.ts).
	let icon = $state('');

	onMount(() => {
		icon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href ?? '';
	});

	function later() {
		putOff = true;
		dismissInstall();
	}
</script>

{#if visible}
	<div
		class="rounded-lg border border-border-card bg-background p-4 {place}"
		role="region"
		aria-label="Installer {appLabel}"
		transition:slide={{ duration: motion(200) }}
	>
		<div class="flex items-start gap-3">
			<img
				src={icon}
				alt="Germinal"
				class="h-10 w-10 shrink-0 rounded-xl"
				aria-hidden="true"
			/>
			<div class="min-w-0 flex-1">
				<p class="text-sm font-semibold text-foreground">Installer {appLabel}</p>
				<p class="mt-0.5 text-xs text-foreground-alt">
					{app === 'admin'
						? "L'admin s'ouvrira en plein écran depuis l'écran d'accueil."
						: "Le portail s'ouvrira en plein écran depuis l'écran d'accueil."}
				</p>
				<div class="mt-2 flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={openInstall}
						class="min-h-11 rounded-md bg-foreground px-4 text-sm font-semibold text-background transition-colors hover:bg-foreground/85"
					>
						{installOffer.platform === 'ios' ? 'Comment faire' : 'Installer'}
					</button>
					<button
						type="button"
						onclick={later}
						class="min-h-11 rounded-md px-3 text-sm font-medium text-foreground-alt hover:text-foreground"
					>
						Plus tard
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
