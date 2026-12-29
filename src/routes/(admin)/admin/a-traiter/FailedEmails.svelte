<script lang="ts">
	/**
	 * « Emails non partis »: each is sent again, sent to a corrected address, or closed. The server
	 * says which of the three may be done (`failed-emails.ts`): what would be wrong is not offered.
	 */
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { CircleAlert } from '@lucide/svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import RowAction from '#lib/components/admin/RowAction.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { rowButton } from '#lib/actions/focus-back.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import { tick } from 'svelte';
	import type { PageData } from './$types';

	type Email = PageData['emails'][number];

	let { emails, button }: { emails: Email[]; button: string } = $props();

	const toast = getToastContext();
	const uid = $props.id();
	let question = $state<Question>();

	/** The row may no longer say what is true. */
	const readAgain = () => void refreshAll();
	const named = (email: Email) => `${email.name}${email.to ? ` à ${email.to}` : ''}`;
	const fieldsOf = (email: Email) => ({ id: email.id, version: String(email.version), shown: email.to ?? '' });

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

	let correcting = $state.raw<Email | null>(null);
	let isOpen = $state(false);
	/** What was typed for each email, for a window closed by accident. */
	let typed = $state<Record<string, { was: string | null; address: string; onReservation: boolean }>>({});
	let goBack = () => {};

	function openCorrection(email: Email, from: HTMLElement) {
		// Not over an address that has changed since.
		if (typed[email.id]?.was !== email.to) typed[email.id] = { was: email.to, address: email.to ?? '', onReservation: false };
		correcting = email;
		correct.clear();
		from.focus({ preventScroll: true });
		goBack = rowButton(from);
		isOpen = true;
	}

	const correct = sending({
		says: 'once',
		done: ({ message }) => {
			isOpen = false;
			delete typed[correcting!.id];
			toast.success('Succès', message ?? '');
		},
		after: async () => {
			await tick();
			if (!isOpen) goBack();
		},
		failed: (problem, answer) => {
			// Refused for the address: said under it. For anything else, the row has changed.
			if (!answer || answer.field) return;
			isOpen = false;
			toast.error(answer.unknown ? 'Peut-être parti' : 'Email non envoyé', problem.text);
			readAgain();
			return true;
		}
	});

	const WINDOW_BUTTON =
		'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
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
			onclick={(event) => openCorrection(email, event.currentTarget)}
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
				<CircleAlert size={17} class="text-amber-500" />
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
						<th class="px-4 py-3"></th>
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

<Modal
	bind:isOpen
	title="Corriger l’adresse et renvoyer"
	description={correcting ? [`« ${correcting.name} »`, correcting.about].filter(Boolean).join(' · ') : undefined}
	held={correct.busy}
>
	{#if correcting && typed[correcting.id]}
		<form method="POST" action="?/correctEmail" class="text-left" novalidate use:enhance={correct.enhance}>
			{#each Object.entries(fieldsOf(correcting)) as [name, value] (name)}
				<input type="hidden" {name} {value} />
			{/each}
			<label for="{uid}-address" class="mb-1 block text-sm font-medium text-foreground">Adresse email</label>
			<input
				id="{uid}-address"
				name="address"
				type="email"
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				bind:value={typed[correcting.id].address}
				aria-describedby="{uid}-address-refusal"
				class="min-h-11 w-full rounded-lg border border-border-input bg-background px-3 text-base text-foreground lg:text-sm"
			/>
			<FieldRefusal send={correct} name="address" of="{uid}-address">
				{#if correcting.opensTicket}Cet email ouvre le billet : seule la bonne personne doit le recevoir.{/if}
			</FieldRefusal>
			{#if correcting.correction === 'reservation'}
				<label class="mt-2 flex min-h-11 items-center gap-3 text-sm text-foreground">
					<input type="checkbox" name="onReservation" value="yes" bind:checked={typed[correcting.id].onReservation} class="size-5 shrink-0" />
					Corriger aussi la réservation
				</label>
				<p class="text-xs text-foreground-alt">Sinon, les prochains emails partiront encore à l’adresse de la réservation.</p>
			{:else if correcting.correction === 'waitlist'}
				<p class="mt-2 text-xs text-foreground-alt">L’adresse est corrigée aussi dans la liste d’attente.</p>
			{/if}
			<SendProblem problem={correct.problem?.field ? null : correct.problem} place="mt-3 min-h-10" />
			<div class="mt-3 flex flex-wrap justify-end gap-2">
				<button
					type="button"
					onclick={() => (isOpen = false)}
					disabled={correct.busy}
					class="{WINDOW_BUTTON} border border-border-input text-foreground hover:bg-muted"
				>
					Annuler
				</button>
				<SendButton busy={correct.busy} doing="Envoi…" class="{WINDOW_BUTTON} bg-foreground text-background hover:opacity-90">Renvoyer</SendButton>
			</div>
		</form>
	{/if}
</Modal>
