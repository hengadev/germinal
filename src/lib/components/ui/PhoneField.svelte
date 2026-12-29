<!--
	A phone number, in place of an <input>. It is checked when the field is left
	and when the form is sent, which stops there. The line below keeps its place,
	even empty, with room for two rows: a reason that comes or goes moves nothing.
	While nothing is wrong, what is written inside <PhoneField> takes that place.
-->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { PHONE_EXAMPLE, phoneProblem } from '#lib/utils/phone.ts';

	interface Props extends Omit<HTMLInputAttributes, 'type' | 'value'> {
		id: string;
		value: string;
		/** A text message leaves for this number: it is needed, and a landline will not do. */
		forTexts?: boolean;
		/** Why the server will not have it, said on the line as its own reasons are. */
		refusal?: string;
		children?: Snippet;
	}

	let { id, value = $bindable(), forTexts = false, refusal, class: look, children, ...rest }: Props = $props();

	let field: HTMLInputElement;
	/** Nothing is said of a number while it is typed for the first time. */
	let looked = $state(false);
	const problem = $derived(phoneProblem(value, forTexts));
	const shown = $derived(refusal || (looked ? problem : undefined));

	$effect(() => {
		if (refusal) tick().then(() => field.focus());
	});

	// The browser then keeps the form from leaving, as for a required field.
	$effect(() => field.setCustomValidity(problem ?? ''));

	/** For what is not a real form: false, with the reason under the field, when the number does not work. */
	export function check(): boolean {
		return field.reportValidity();
	}
</script>

<input
	placeholder={PHONE_EXAMPLE}
	{...rest}
	bind:this={field}
	bind:value
	{id}
	type="tel"
	aria-invalid={shown ? 'true' : undefined}
	aria-describedby="{id}-line"
	onchange={() => (looked = true)}
	oninvalid={(event) => {
		// The reason is written below, in place of the browser's bubble.
		event.preventDefault();
		looked = true;
		field.focus();
	}}
	class={[look, 'aria-invalid:border-red-600 aria-invalid:focus:ring-red-600 dark:aria-invalid:border-red-400 dark:aria-invalid:focus:ring-red-400']}
/>
<p id="{id}-line" class="mt-1 min-h-8 text-sm leading-4 max-[374px]:text-xs">
	{#if shown}<span role="alert" class="text-red-700 dark:text-red-300">{shown}</span>{:else}{@render children?.()}{/if}
</p>
