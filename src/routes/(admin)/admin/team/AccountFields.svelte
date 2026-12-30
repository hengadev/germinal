<!-- The fields of an account of the team, for a new one and for one that is corrected. A refusal is said under its field. -->
<script lang="ts">
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import PhoneField from '#lib/components/ui/PhoneField.svelte';
	import type { sending } from '#lib/utils/sending.svelte.ts';
	import { missingField, type TypedAccount } from '#lib/utils/team-account.ts';

	interface Props {
		typed: TypedAccount;
		send: ReturnType<typeof sending>;
		askPhone?: boolean;
		/** The invitation leaves by text message: a mobile is needed. */
		forTexts?: boolean;
	}

	let { typed = $bindable(), send, askPhone = true, forTexts = false }: Props = $props();

	const uid = $props.id();
	let phoneField = $state<PhoneField>();

	/** False, with the reason under the field, when it is no use sending the form. */
	export function check(): boolean {
		const missing = missingField(typed);
		if (missing) send.refuse(missing.field, missing.error);
		return !missing && (phoneField?.check() ?? true);
	}

	const label = 'block text-sm font-medium text-foreground mb-1';
	const look =
		'w-full min-h-11 px-3 py-2 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-primary aria-invalid:border-red-600 dark:aria-invalid:border-red-400';
</script>

<p class="text-sm text-muted-foreground mb-4"><span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span> obligatoire</p>
<div class="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-4">
	<div>
		<label for="{uid}-firstName" class={label}>Prénom <span class="text-red-700 dark:text-red-300">*</span></label>
		<input id="{uid}-firstName" type="text" bind:value={typed.firstName} required autocomplete="off" placeholder="Jean" class={look} disabled={send.busy} />
		<FieldRefusal {send} name="firstName" of="{uid}-firstName" />
	</div>
	<div>
		<label for="{uid}-lastName" class={label}>Nom <span class="text-red-700 dark:text-red-300">*</span></label>
		<input id="{uid}-lastName" type="text" bind:value={typed.lastName} required autocomplete="off" placeholder="Dupont" class={look} disabled={send.busy} />
		<FieldRefusal {send} name="lastName" of="{uid}-lastName" />
	</div>
</div>
<div>
	<label for="{uid}-email" class={label}>Adresse email <span class="text-red-700 dark:text-red-300">*</span></label>
	<input id="{uid}-email" type="email" bind:value={typed.email} required autocomplete="off" placeholder="jean.dupont@exemple.fr" class={look} disabled={send.busy} />
	<FieldRefusal {send} name="email" of="{uid}-email" />
</div>
{#if askPhone}
	<div>
		<label for="{uid}-phone" class={label}>
			Numéro de téléphone
			{#if forTexts}
				<span class="text-red-700 dark:text-red-300">*</span>
			{:else}
				
			{/if}
		</label>
		<PhoneField
			bind:this={phoneField}
			id="{uid}-phone"
			bind:value={typed.phone}
			{forTexts}
			refusal={send.refusedAt('phone')}
			autocomplete="off"
			class={look}
			oninput={send.clear}
			disabled={send.busy}
		/>
	</div>
{/if}
