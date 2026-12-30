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
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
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
		<p class="mt-1 text-foreground-alt">{email.blocked}</p>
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
	<section class="mb-8">
		<div class="mb-3">
			<h2 class="flex items-center gap-2 text-lg font-semibold text-foreground">
				<CircleAlert size={17} class="shrink-0 text-amber-700 dark:text-amber-300" />
				Emails non partis
				<span class="text-sm font-normal text-muted-foreground">({emails.length})</span>
			</h2>
			<p class="text-sm text-muted-foreground">
				L’application a essayé d’envoyer ces emails, sans y arriver. Vérifiez l’adresse et renvoyez-les. Si la personne a été prévenue
				autrement, appuyez sur «&nbsp;C’est réglé&nbsp;».
			</p>
		</div>
		<SlidingBox label="Emails non partis" class="hidden rounded-lg border border-border-card bg-background xl:block">
			<table class="w-full text-sm">
				<thead>
					<tr class="border-b border-border-card text-left text-xs font-medium tracking-wider text-muted-foreground uppercase">
						<th class="px-4 py-3">Email</th>
						<th class="px-4 py-3">Pour</th>
						<th class="px-4 py-3">Pourquoi</th>
						<th class="px-4 py-3"><span class="sr-only">Action</span></th>
					</tr>
				</thead>
				<tbody>
					{#each emails as email (email.id)}
						<tr class="border-b border-border-card align-top last:border-b-0">
							<td class="min-w-40 px-4 py-3">
								<p class="font-semibold">{email.name}</p>
								<p class="text-foreground-alt">{email.about}</p>
							</td>
							<td class="max-w-72 px-4 py-3 break-words">{email.to ?? '—'}</td>
							<td class="max-w-72 min-w-48 px-4 py-3">
								{@render why(email)}
								<p class="mt-1 text-foreground-alt">Dernier essai le {dateTime(email.failedAt, PARIS)}</p>
							</td>
							<td class="px-4 py-3">
								<!-- « Renvoyer » and « Corriger l’adresse et renvoyer » on one line. -->
								<div class="ml-auto flex w-88 flex-wrap justify-end gap-2">{@render buttons(email)}</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</SlidingBox>
		<div class="space-y-3 xl:hidden">
			{#each emails as email (email.id)}
				{#snippet reason()}
					<div class="font-normal">{@render why(email)}</div>
				{/snippet}
				{#snippet under()}
					{#if email.about}<p class="text-sm text-foreground-alt">{email.about}</p>{/if}
				{/snippet}
				{#snippet actions()}
					{@render buttons(email)}
				{/snippet}
				<ValuesCard
					title={email.name}
					level={3}
					{under}
					values={[
						{ name: 'Pour', value: email.to, wide: true },
						{ name: 'Dernier essai', value: dateTime(email.failedAt, PARIS), wide: true },
						{ name: 'Pourquoi', value: reason, wide: true }
					]}
					{actions}
				/>
			{/each}
		</div>
	</section>
{/if}

<Question bind:this={question} />

<CorrectAddress bind:this={correction} />
