<script lang="ts">
	// A field that holds money: text with the decimal keyboard, read the French way whatever
	// the browser's language. A number field turns « 85,50 » into 8550 on a computer set to
	// English, and changes under the wheel. What is typed stays until the field is left.
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { AMOUNT_REFUSAL, formatCurrency, readAmount, writeAmount } from '#lib/utils/currency.ts';

	let {
		value = $bindable(null),
		min,
		max,
		currency = 'EUR',
		refusal = '',
		hint = '',
		messageClass = 'min-h-9 w-0 min-w-full pt-1 text-xs leading-4',
		typed = $bindable(null),
		oninput,
		onblur,
		'aria-invalid': ariaInvalid,
		'aria-describedby': describedBy,
		...rest
	}: Omit<HTMLInputAttributes, 'value' | 'min' | 'max' | 'type'> & {
		/** In major units; null when empty, NaN when what is written is not an amount. */
		value?: number | null;
		/** The text as typed: bound where it is kept after the field is gone. */
		typed?: string | null;
		/** In major units, like the value; `currency` says how they are named. */
		min?: number;
		max?: number;
		currency?: string;
		/** A refusal of the host's own, written where the field writes its own. */
		refusal?: string;
		/** Said in the same place, as long as nothing is refused. */
		hint?: string;
		/** The size of the place kept for a refusal, where the default does not fit. */
		messageClass?: string;
	} = $props();

	const uid = $props.id();
	let input: HTMLInputElement | undefined = $state();
	/** Nothing is refused while it is being typed. */
	let typing = $state(false);
	/** A send was tried with this required field empty. */
	let asked = $state(false);

	// What was typed is shown as long as it still says the value.
	const shown = $derived(typed !== null && Object.is(readAmount(typed), value) ? typed : writeAmount(value));

	const money = (amount: number) => formatCurrency(Math.round(amount * 100), currency, 'fr-FR');
	const wrong = $derived.by(() => {
		if (value === null) return asked && rest.required ? AMOUNT_REFUSAL : '';
		if (Number.isNaN(value)) return AMOUNT_REFUSAL;
		if (max !== undefined && value > max) return `Le maximum est de ${money(max)}.`;
		if (min !== undefined && value < min) return `Le minimum est de ${money(min)}.`;
		return '';
	});
	const message = $derived(refusal || (typing ? '' : wrong));

	// The browser then holds the form back by itself.
	$effect(() => input?.setCustomValidity(wrong));
</script>

<input
	bind:this={input}
	type="text"
	inputmode="decimal"
	autocomplete="off"
	{...rest}
	value={shown}
	aria-invalid={message ? 'true' : ariaInvalid}
	aria-describedby={[describedBy, message || hint ? `${uid}-refusal` : ''].filter(Boolean).join(' ') || undefined}
	oninput={(event) => {
		typing = true;
		typed = event.currentTarget.value;
		value = readAmount(typed);
		oninput?.(event);
	}}
	onblur={(event) => {
		typing = false;
		if (!Number.isNaN(value)) typed = null;
		onblur?.(event);
	}}
	oninvalid={(event) => {
		// The reason is written under the field: no bubble of the browser's, in its language.
		event.preventDefault();
		typing = false;
		asked = true;
		// The cursor goes to the first field at fault, this one if it is it. (Read from `validity`:
		// asking with `:invalid` sends the event again in some engines.)
		const fields = Array.from(event.currentTarget.form?.elements ?? []) as HTMLInputElement[];
		if (fields.find((field) => field.willValidate && !field.validity.valid) === event.currentTarget) event.currentTarget.focus();
	}}
/>
<!-- Its place is kept from the start: a refusal moves nothing. -->
<span id="{uid}-refusal" aria-live="polite" class="block {message ? 'text-red-700 dark:text-red-300' : 'text-foreground-alt tabular-nums'} {messageClass}">{message || hint}</span>
