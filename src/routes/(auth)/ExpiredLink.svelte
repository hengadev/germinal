<!--
	What the page of a password link shows when the link no longer works: too
	old, already used, or replaced by a newer one.
-->
<script lang="ts">
	import { LINK_LASTS } from '#lib/utils/password-links.ts';

	interface Props {
		/** Who can help when the new link does not arrive, for example « un administrateur ». */
		askWho: string;
		loginUrl: string;
	}

	let { askWho, loginUrl }: Props = $props();

	/** « Mot de passe oublié ? » is on the same address as the login: it sends an invitation again too. */
	const forgotUrl = $derived(loginUrl.replace(/login$/, 'forgot-password'));
</script>

<div class="text-center">
	<h1 class="text-2xl font-bold text-foreground text-balance">Ce lien ne fonctionne plus</h1>
	<p class="text-foreground-alt mt-2 text-balance">
		Une invitation est valable {LINK_LASTS.invitation.said}, un lien pour un nouveau mot de passe {LINK_LASTS.password.said}. Un lien ne sert qu’une fois.
	</p>
</div>

<div class="mt-8 divide-y divide-border-card border-t border-border-card">
	<div class="py-5">
		<h2 class="font-medium text-foreground">Pas encore de mot de passe, ou oublié&nbsp;?</h2>
		<p class="text-sm text-foreground-alt mt-1">Un nouveau lien part à l’adresse de votre compte. S’il n’arrive pas, adressez-vous à {askWho}.</p>
		<a
			href={forgotUrl}
			class="mt-3 w-full inline-flex min-h-11 items-center justify-center px-4 py-2 border border-border-input text-foreground rounded-lg hover:bg-muted transition-colors"
		>
			Recevoir un nouveau lien
		</a>
	</div>
	<div class="pt-5">
		<h2 class="font-medium text-foreground">Mot de passe déjà choisi ?</h2>
		<a
			href={loginUrl}
			class="mt-3 w-full inline-flex min-h-11 items-center justify-center px-4 py-2 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors"
		>
			Se connecter
		</a>
	</div>
</div>
