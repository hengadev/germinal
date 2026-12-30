<script lang="ts">
	/**
	 * « Emails non partis »: each is sent again, sent to a corrected address, or closed. The server
	 * says which of the three may be done (`failed-emails.ts`): what would be wrong is not offered.
	 */
	import { refreshAll } from '$app/navigation';
	import { CircleAlert } from '@lucide/svelte';
	import CorrectAddress, { fieldsOf } from '#lib/components/admin/CorrectAddress.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import RowAction from '#lib/components/admin/RowAction.svelte';
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import type { PageData } from './$types';

	type Email = PageData['emails'][number];

	let { emails, button }: { emails: Email[]; button: string } = $props();

	let question = $state<Question>();
	let correction = $state<CorrectAddress>();

	/** The row may no longer say what is true. */
	const readAgain = () => void refreshAll();
	const named = (email: Email) => `${email.name}${email.to ? ` à ${email.to}` : ''}`;

	function askAgain(email: Email, from: EventTarget | null) {
		question?.ask(
			{
				title: 'Renvoyer cet email ?',
				text: `« ${email.name} » est peut-être déjà arrivé à ${email.to} : il arriverait alors deux fois.`,
				confirm: 'Renvoyer',
				doing: 'Envoi…',
				says: 'once',
				plain: true,
				action: '?/sendEmail',
				fields: fieldsOf(email),
				failed: readAgain
			},
			from
		);
	}

	function askSettled(email: Email, from: EventTarget | null) {
		question?.ask(
			{
				title: 'C’est réglé ?',
				text: `« ${email.name} »${email.to ? ` pour ${email.to}` : ''} quitte cette liste sans être renvoyé. On ne peut pas l’y remettre.`,
				confirm: 'C’est réglé',
				doing: 'Enregistrement…',
				plain: true,
				action: '?/settleEmail',
				fields: fieldsOf(email),
				failed: readAgain
			},
			from
		);
	}
</script>

{#snippet why(email: Email)}
	<p>{email.why}</p>
	{#if email.blocked}
		<p class="mt-1 text-muted-foreground">{email.blocked}</p>
	{/if}
{/snippet}

{#snippet buttons(email: Email)}
	{#if !email.blocked}
		{#if email.mayHaveLeft}
			<button
				type="button"
				data-asks="email-again"
				aria-label="Renvoyer : {named(email)}"
				onclick={(event) => askAgain(email, event.currentTarget)}
				class={button}
			>
				Renvoyer
			</button>
		{:else}
			<RowAction
				action="?/sendEmail"
				fields={fieldsOf(email)}
				says="once"
				doing="Envoi…"
				onrefused={readAgain}
				aria-label="Renvoyer : {named(email)}"
				class={button}
			>
				Renvoyer
			</RowAction>
		{/if}
	{/if}
	{#if email.correction}
		<button
			type="button"
			data-asks="email-address"
			aria-label="Corriger l’adresse et renvoyer : {named(email)}"
			onclick={(event) => correction?.ask(email, event.currentTarget)}
			class={button}
		>
			Corriger l’adresse et renvoyer
		</button>
	{/if}
	<button
		type="button"
		data-asks="email-settled"
		aria-label="C’est réglé : {named(email)}"
		onclick={(event) => askSettled(email, event.currentTarget)}
		class={button}
	>
		C’est réglé
	</button>
	{#if email.open}
		<a href={email.open.href} class={button}>{email.open.label}</a>
	{/if}
{/snippet}

{#if emails.length > 0}
	<section class="mb-9">
		<div class="mb-3 px-1 lg:px-3">
			<h2 class="flex items-center gap-2 text-lg font-semibold text-foreground">
				<CircleAlert size={17} class="shrink-0 text-foreground" />
				Emails non partis
				<span class="text-sm font-normal text-muted-foreground" style="font-family: var(--font-sans)">({emails.length})</span>
			</h2>
			<p class="text-sm text-muted-foreground">
				L’application a essayé d’envoyer ces emails, sans y arriver. Vérifiez l’adresse et renvoyez-les. Si la personne a été prévenue
				autrement, appuyez sur «&nbsp;C’est réglé&nbsp;».
			</p>
		</div>
		<!-- One line an email, the same at every width: which one and to whom, why it did not
		     leave, then what can be done. -->
		<ul aria-label="Emails non partis" class="border-t border-foreground/10">
			{#each emails as email (email.id)}
				<li class="grid items-start gap-x-5 gap-y-1 border-b border-foreground/10 px-1 py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_13rem] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_22rem] lg:px-3">
					<div class="min-w-0">
						<h3 class="text-[1.0625rem] leading-snug font-medium break-words text-foreground">{email.name}</h3>
						{#if email.about}<p class="text-[0.9rem] leading-snug break-words text-muted-foreground">{email.about}</p>{/if}
						<p class="text-[0.9rem] leading-snug break-words text-muted-foreground"><span class="sr-only">Pour</span> {email.to ?? '—'}</p>
					</div>
					<div class="min-w-0 text-[0.9375rem] leading-snug text-foreground">
						{@render why(email)}
						<p class="mt-1 text-[0.9rem] text-muted-foreground">Dernier essai le {dateTime(email.failedAt, PARIS)}</p>
					</div>
					<!-- « Renvoyer » and « Corriger l’adresse et renvoyer » on one line of a computer. -->
					<div class="flex flex-wrap gap-2 max-lg:pt-2 lg:justify-end">{@render buttons(email)}</div>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<Question bind:this={question} />

<CorrectAddress bind:this={correction} />
