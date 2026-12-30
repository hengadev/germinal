<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { Mail, Pencil, RotateCcw, Ticket, Trash2 } from '@lucide/svelte';
	import type { PageData } from './$types';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import CorrectAddress, { fieldsOf } from '#lib/components/admin/CorrectAddress.svelte';
	import ListFilters from '#lib/components/admin/ListFilters.svelte';
	import NoResult from '#lib/components/admin/NoResult.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import RowActions from '#lib/components/admin/RowActions.svelte';
	import type { RowActionItem } from '#lib/components/admin/row-actions.ts';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { EMAIL_KINDS, EMAIL_STATES } from '#lib/utils/email-kinds.ts';
	import { dateTime, PARIS, plain } from '#lib/utils/french-dates.ts';
	import { listAddress } from '#lib/utils/list-address.svelte.ts';
	import SeeEmail from './SeeEmail.svelte';

	type Email = PageData['emails'][number];

	let { data }: { data: PageData } = $props();

	// The two filters are in the address, and the server answers them.
	const list = listAddress();
	const filtered = $derived(Boolean(data.filters.status || data.filters.type));
	const showAll = () => list.clear('status', 'type');

	const selectClass =
		'w-full min-h-11 lg:min-h-0 px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';

	let question = $state<Question>();
	let correction = $state<CorrectAddress>();
	let viewer = $state<SeeEmail>();

	const at = (day: string) => dateTime(day, PARIS);
	const named = (email: Email) => plain(`${email.name} à ${email.recipient}, ${at(email.createdAt)}`);

	const LOOKS = {
		sent: 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300',
		pending: 'bg-yellow-50 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300',
		sending: 'bg-yellow-50 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300',
		failed: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
		settled: 'bg-muted text-foreground-alt'
	};
	const stateOf = (email: Email) => (email.mayHaveLeft ? 'Peut-être parti' : EMAIL_STATES[email.state]);

	/** What became of it, and when. */
	function when(email: Email): string {
		const tries = email.tries > 0 ? `${email.tries} essai${email.tries > 1 ? 's' : ''}` : '';
		const day =
			email.state === 'sent' ? email.sentAt && `Le ${at(email.sentAt)}` : email.lastAttemptAt && `Dernier essai le ${at(email.lastAttemptAt)}`;
		return [day, tries].filter(Boolean).join('\u00a0· ');
	}

	const see = (email: Email, from: HTMLElement) =>
		viewer?.see({ id: email.id, subject: email.subject, under: `${email.name} · à\u00a0${email.recipient} · ${stateOf(email)}` }, from);

	function askAgain({ again, name }: Email, from: HTMLElement) {
		if (!again) return;
		question?.ask(
			{
				title: 'Renvoyer cet email ?',
				text: again.mayHaveLeft
					? `« ${name} » est peut-être déjà arrivé à ${again.to} : il arriverait alors deux fois.`
					: `« ${name} » part à ${again.to}.`,
				confirm: 'Renvoyer',
				doing: 'Envoi…',
				says: 'once',
				plain: true,
				action: '?/sendEmail',
				fields: fieldsOf(again),
				// The row may no longer say what is true.
				failed: () => void refreshAll()
			},
			from
		);
	}

	const askDelete = (email: Email, from: HTMLElement) =>
		question?.ask(
			{
				title: 'Supprimer cet email ?',
				text: [
					`« ${email.subject} », pour ${email.recipient}.`,
					email.state === 'pending' && 'Il n’est pas encore parti : il ne partira pas.',
					email.again && 'Il quitte aussi « Emails non partis », sans être renvoyé.',
					'Cette suppression est définitive.'
				]
					.filter(Boolean)
					.join(' '),
				confirm: 'Supprimer l’email',
				doing: 'Suppression…',
				action: '?/delete',
				fields: { emailId: email.id }
			},
			from
		);

	const askDeleteOld = (from: EventTarget | null) =>
		question?.ask(
			{
				title: 'Supprimer les anciens emails ?',
				text: 'Tous les emails envoyés il y a plus de 30 jours seront retirés de la liste. Cette suppression est définitive.',
				confirm: 'Supprimer les anciens emails',
				doing: 'Suppression…',
				action: '?/deleteOld'
			},
			from
		);

	function actionsOf(email: Email): RowActionItem[] {
		const { again } = email;
		const actions: RowActionItem[] = [];
		if (email.reservation) actions.push({ label: 'Ouvrir la réservation', icon: Ticket, href: email.reservation });
		if (again) {
			actions.push({ label: 'Renvoyer', icon: RotateCcw, refused: again.blocked ?? undefined, run: (from) => askAgain(email, from) });
			if (again.correction) actions.push({ label: 'Corriger l’adresse et renvoyer', icon: Pencil, run: (from) => correction?.ask(again, from) });
		}
		actions.push({
			label: 'Supprimer',
			said: `Supprimer : ${named(email)}`,
			icon: Trash2,
			danger: true,
			refused: email.state === 'sending' ? 'Il est en cours d’envoi.' : undefined,
			run: (from) => askDelete(email, from)
		});
		return actions;
	}
</script>

<svelte:head>
	<title>Emails envoyés | Tableau de bord Admin</title>
</svelte:head>

{#snippet state(email: Email)}
	<span class="inline-flex rounded-full px-2.5 py-1 text-xs font-medium {LOOKS[email.state]}">{stateOf(email)}</span>
{/snippet}

{#snippet more(email: Email)}
	{#if when(email)}<p class="text-foreground-alt">{when(email)}</p>{/if}
	{#if email.why}<p class="text-foreground">{email.why}</p>{/if}
	{#if email.again?.blocked}
		<p class="text-foreground-alt">{email.again.blocked}</p>
	{:else if email.state === 'failed' && !email.again}
		<p class="text-foreground-alt">Ne sert plus</p>
	{/if}
{/snippet}

{#snippet address(email: Email)}
	{email.recipient}
	{#if email.again?.to && email.again.to.toLowerCase() !== email.recipient.toLowerCase()}
		<span class="block font-normal text-foreground-alt">Corrigée depuis : {email.again.to}</span>
	{/if}
{/snippet}

{#snippet buttons(email: Email, card: boolean)}
	<button
		type="button"
		data-asks="see-email"
		aria-label="Voir l’email : {named(email)}"
		onclick={(event) => see(email, event.currentTarget)}
		class="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border-input px-3 text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted {card ? '' : 'lg:min-h-9'}"
	>
		Voir l’email
	</button>
	<!-- On a card too: « Voir l’email » is written, and one line of buttons is enough. -->
	<RowActions name={named(email)} list="emails" actions={actionsOf(email)} />
{/snippet}

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<BackLink href="/admin/settings" />
	<div class="mb-4 lg:mb-8">
		<h1 class="text-2xl font-semibold text-foreground mb-2">Emails envoyés</h1>
		<p class="text-sm text-foreground-alt lg:text-base">Ce que l’application a écrit aux clients et à l’équipe, et ce que chaque email est devenu.</p>
	</div>

	<ListFilters
		active={[data.filters.status, data.filters.type].filter(Boolean).length}
		results={data.emails.length}
		{filtered}
		onreset={showAll}
	>
		{#snippet fields(id)}
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-status" class="mb-1 block text-sm font-medium text-foreground-alt">Statut</label>
				<select id="{id}-status" value={data.filters.status} onchange={(event) => list.choose({ status: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les statuts</option>
					{#each Object.entries(EMAIL_STATES) as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
			</div>
			<div class="min-w-0 lg:flex-1">
				<label for="{id}-type" class="mb-1 block text-sm font-medium text-foreground-alt">Type</label>
				<select id="{id}-type" value={data.filters.type} onchange={(event) => list.choose({ type: event.currentTarget.value })} class={selectClass}>
					<option value="">Tous les types</option>
					{#each Object.entries(EMAIL_KINDS) as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
			</div>
		{/snippet}
		{#snippet summary()}
			<span>
				{#if data.total > data.emails.length}
					Les {data.emails.length} derniers emails sur {data.total}
				{:else}
					{data.total} email{data.total > 1 ? 's' : ''}
				{/if}
			</span>
		{/snippet}
	</ListFilters>

	{#if data.emails.length === 0 && filtered}
		<NoResult onreset={showAll} />
	{:else if data.emails.length === 0}
		<div class="rounded-lg border border-border-card bg-background p-12 text-center">
			<Mail size={48} class="mx-auto mb-4 text-muted-foreground" aria-hidden="true" />
			<h2 class="text-xl font-semibold text-foreground">Aucun email pour le moment</h2>
		</div>
	{:else}
		<SlidingBox label="Emails" class="hidden rounded-lg border border-border-card bg-background lg:block">
			<table class="w-full text-sm">
				<thead class="border-b border-border-card bg-muted">
					<tr class="text-left text-xs font-semibold tracking-wider text-foreground-alt uppercase">
						<th class="px-3 py-3 xl:px-4">Email</th>
						<th class="px-3 py-3 xl:px-4">Pour</th>
						<th class="px-3 py-3 xl:px-4">Statut</th>
						<th class="w-px px-3 py-3 xl:px-4"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.emails as email (email.id)}
						<tr class="align-top">
							<td class="max-w-64 min-w-36 px-3 py-3 break-words xl:px-4">
								<p class="font-semibold text-foreground">{email.name}</p>
								<p class="text-foreground-alt">{email.subject}</p>
							</td>
							<td class="max-w-48 px-3 py-3 break-words text-foreground xl:max-w-64 xl:px-4">{@render address(email)}</td>
							<td class="min-w-40 px-3 py-3 xl:px-4">
								{@render state(email)}
								<div class="mt-1 space-y-1">
									{@render more(email)}
									<p class="text-foreground-alt">Écrit le {at(email.createdAt)}</p>
								</div>
							</td>
							<td class="px-3 py-3 xl:px-4">
								<div class="flex items-center justify-end gap-1">{@render buttons(email, false)}</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</SlidingBox>

		<div class="space-y-3 lg:hidden">
			{#each data.emails as email (email.id)}
				{#snippet under()}
					<p class="mb-2 text-sm break-words text-foreground-alt">{email.subject}</p>
					{@render state(email)}
					<div class="mt-1 space-y-1 text-sm">{@render more(email)}</div>
				{/snippet}
				{#snippet to()}{@render address(email)}{/snippet}
				{#snippet actions()}{@render buttons(email, true)}{/snippet}
				<ValuesCard
					title={email.name}
					{under}
					values={[
						{ name: 'Pour', value: to, wide: true },
						{ name: 'Écrit le', value: at(email.createdAt), wide: true }
					]}
					{actions}
				/>
			{/each}
		</div>

		<div class="mt-6">
			<button
				type="button"
				data-asks="delete-old-emails"
				onclick={(event) => askDeleteOld(event.currentTarget)}
				class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-input px-4 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
			>
				<Trash2 size={16} aria-hidden="true" />
				Supprimer les emails envoyés il y a plus de 30 jours
			</button>
		</div>
	{/if}
</div>

<Question bind:this={question} />
<CorrectAddress bind:this={correction} />
<SeeEmail bind:this={viewer} />
