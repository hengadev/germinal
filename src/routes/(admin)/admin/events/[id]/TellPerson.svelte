<!--
	Above the button that gives someone work: whether they are told, and how.
	The line keeps its place while nobody is picked, with room for two rows on a
	phone: picking a person moves nothing.
-->
<script lang="ts" module>
	import { textablePhone } from '#lib/utils/phone.ts';

	interface Person {
		firstName: string;
		lastName: string;
		phone: string | null;
	}

	/** Always by email. By SMS too, where texts are on and the number receives them. */
	const byText = (person: Person, textMessages: boolean) =>
		textMessages && textablePhone(person.phone ?? '') !== null;

	/** What the toast says of it, once the work is saved. */
	export function whatWasSent(person: Person, textMessages: boolean, notify: boolean): string {
		const messages = !notify
			? 'Aucun message n’est envoyé'
			: byText(person, textMessages)
				? 'Un email et un SMS sont envoyés'
				: 'Un email est envoyé';
		return `${messages} à ${person.firstName} ${person.lastName}.`;
	}
</script>

<script lang="ts">
	interface Props {
		/** Who gets the work. */
		person: Person | undefined;
		/** They have it already: nothing is sent. */
		known?: boolean;
		textMessages: boolean;
		notify: boolean;
		disabled?: boolean;
	}

	let { person, known = false, textMessages, notify = $bindable(), disabled = false }: Props = $props();
</script>

<div class="min-h-10 sm:min-h-5 text-sm">
	{#if person && known}
		<p class="text-foreground-alt">Aucun message : {person.firstName} {person.lastName} a déjà cette tâche.</p>
	{:else if person}
		<label class="flex items-start gap-2 text-foreground">
			<input type="checkbox" class="mt-[3px]" bind:checked={notify} {disabled} />
			<span>Prévenir {person.firstName} {person.lastName} par email{byText(person, textMessages) ? ' et par SMS' : ''}</span>
		</label>
	{/if}
</div>
