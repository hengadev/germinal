<!--
	The form of the four pages where someone chooses a password: « Changer le
	mot de passe » in the two apps, and the page that a link by email opens.

	What is wrong is written under the field to correct, and what stops the
	whole form just above the button, at a place kept for it: nothing moves.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { PASSWORD_MIN_LENGTH, passwordProblems, type PasswordProblems } from '#lib/utils/password-rules.ts';
	import PasswordField from './PasswordField.svelte';

	interface Props {
		/** The answer of the server, as the page receives it. */
		form?: { problems?: PasswordProblems } | null;
		/** Ask for the current password: someone signed in changes it. */
		askCurrent?: boolean;
		/** The text of the button. */
		action: string;
		/** Once saved, with what the server says of it. */
		onsaved?: (message: string) => void;
	}

	let { form, askCurrent = false, action, onsaved }: Props = $props();

	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');

	// Nothing is wrong before the first try. From then on, the reasons follow what is typed.
	let tried = $state(false);
	const mistakes = $derived<PasswordProblems>(
		tried ? passwordProblems({ currentPassword: askCurrent ? currentPassword : undefined, newPassword, confirmPassword }) : {},
	);
	// Only the server knows whether the current password is the right one.
	let refused = $derived<PasswordProblems>(form?.problems ?? {});
	const problems = $derived({ ...refused, ...mistakes });

	let sending = $state(false);
	/** Why nothing was saved, when no field is to blame. */
	let failure = $state('');

	const send: SubmitFunction = ({ cancel, formElement }) => {
		// Pressed twice: the first answer is on its way.
		if (sending) return cancel();

		const goToProblem = async () => {
			await tick();
			formElement.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
		};

		tried = true;
		refused = {};
		failure = '';
		if (Object.keys(mistakes).length > 0) {
			cancel();
			goToProblem();
			return;
		}

		sending = true;
		return async ({ result, update }) => {
			sending = false;
			if (result.type === 'error') {
				// The page stays, with what was typed. Without a status, no answer came at all.
				failure = result.status ? 'L’opération n’a pas abouti. Réessayez.' : 'Pas de réponse du serveur. Réessayez.';
				return;
			}
			tried = result.type !== 'success';
			await update({ refreshAll: false });
			if (result.type === 'success') onsaved?.(result.data?.message);
			else await goToProblem();
		};
	};
</script>

<form method="POST" use:enhance={send} novalidate>
	{#if askCurrent}
		<PasswordField
			name="currentPassword"
			label="Mot de passe actuel"
			autocomplete="current-password"
			bind:value={currentPassword}
			oninput={() => (refused = {})}
			problem={problems.currentPassword}
		/>
	{/if}
	<PasswordField
		name="newPassword"
		label="Nouveau mot de passe"
		autocomplete="new-password"
		bind:value={newPassword}
		problem={problems.newPassword}
	>
		Au moins {PASSWORD_MIN_LENGTH} caractères
	</PasswordField>
	<PasswordField
		name="confirmPassword"
		label="Confirmer le nouveau mot de passe"
		autocomplete="new-password"
		bind:value={confirmPassword}
		problem={problems.confirmPassword}
	>
		{#if failure}
			<span role="alert" class="text-red-700 dark:text-red-300">{failure}</span>
		{/if}
	</PasswordField>

	<button
		type="submit"
		class="w-full bg-foreground text-background py-3 px-4 rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors"
	>
		{sending ? 'Enregistrement…' : action}
	</button>
</form>
