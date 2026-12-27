<script lang="ts">
	/**
	 * La feuille « Fermer aux réservations » (issue 039), ouverte depuis le
	 * menu ⋮. Elle s'ouvre sur le repas à l'écran, sinon sur le prochain
	 * qui n'a pas commencé. On choisit le Service (Déjeuner / Dîner ; pour
	 * un Admin, le Jour d'abord), puis tout le service ou des séances
	 * précises ; le bouton nomme les heures qui seront fermées. Les séances
	 * déjà fermées se rouvrent une à une. Même feuille en bas d'écran que
	 * le formulaire walk-in (issue 038).
	 */
	import { fade, fly } from 'svelte/transition';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { refreshPage } from '#lib/staff/offline/pages.ts';
	import { wholeHours } from '#lib/components/staff/arrivees/helpers.ts';
	import { formatDayKey } from '#lib/utils/event-time.ts';
	import { callAction } from '#lib/staff/call-action.ts';
	import { LoaderCircle, Lock, LockOpen, X } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { StaffBookingSeating } from '#lib/server/services/staff-portal.ts';
	import SheetMessage from '#lib/components/staff/SheetMessage.svelte';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { closeBookingsForm, closeCloseBookingsForm } from './close-bookings-form.svelte';
	import { holdTab } from '#lib/actions/hold-tab.ts';

	let {
		seatings,
		timeZone,
		isAdmin,
		shown = null
	}: {
		seatings: StaffBookingSeating[];
		timeZone: string;
		/** Un Admin choisit d'abord le Jour : il voit toutes les séances à venir. */
		isAdmin: boolean;
		/** Le repas à l'écran derrière la feuille. */
		shown?: { serviceId?: string } | null;
	} = $props();

	const uid = $props.id();
	const toast = getToastContext();
	let sheetEl = $state<HTMLElement | null>(null);
	let submitting = $state(false);
	let error = $state<string | null>(null);
	let dayDate = $state('');
	let serviceId = $state('');
	/** true = tout le service ; sinon les séances cochées. */
	let whole = $state(true);
	let checked = $state<string[]>([]);
	/** L'heure à laquelle la feuille a été ouverte : ce qui est fini ne se ferme plus. */
	let openedAt = $state(0);
	const over = (s: StaffBookingSeating) => Date.parse(s.endTime) <= openedAt;
	const closable = (s: StaffBookingSeating) => !s.closed && !over(s);

	const days = $derived.by(() => {
		const seen = new Map<string, StaffBookingSeating[]>();
		for (const s of seatings) {
			const list = seen.get(s.dayDate) ?? [];
			list.push(s);
			seen.set(s.dayDate, list);
		}
		return [...seen.entries()];
	});
	const daySeatings = $derived(days.find(([d]) => d === dayDate)?.[1] ?? []);
	const services = $derived.by(() => {
		const seen = new Map<string, StaffBookingSeating[]>();
		for (const s of daySeatings) {
			const list = seen.get(s.serviceId) ?? [];
			list.push(s);
			seen.set(s.serviceId, list);
		}
		return [...seen.entries()];
	});
	const service = $derived(services.find(([id]) => id === serviceId)?.[1] ?? []);
	/** Les séances que le bouton fermera. */
	const selected = $derived(service.filter((s) => closable(s) && (whole || checked.includes(s.id))));

	function dayLabel(d: string): string {
		return new Intl.DateTimeFormat('fr-FR', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(`${d}T12:00:00Z`));
	}
	function timeLabel(s: StaffBookingSeating): string {
		return new Intl.DateTimeFormat('fr-FR', {
			hour: '2-digit',
			minute: '2-digit',
			timeZone
		})
			.format(new Date(s.startTime))
			.replace(':', ' h ');
	}
	const kindLabel = (kind: 'lunch' | 'dinner') => (kind === 'lunch' ? 'Déjeuner' : 'Dîner');

	function choose() {
		const next =
			seatings.find((s) => s.serviceId === shown?.serviceId) ??
			seatings.find((s) => Date.parse(s.startTime) > openedAt && !s.closed) ??
			seatings[0];
		dayDate = next?.dayDate ?? '';
		serviceId = next?.serviceId ?? '';
		whole = true;
		checked = [];
	}

	// Le repas est choisi à l'ouverture. Pas relu à la recharge : le choix reste.
	let wasOpen = false;
	$effect(() => {
		const open = closeBookingsForm.open;
		const gone = !seatings.some((s) => s.serviceId === serviceId);
		if (open && (!wasOpen || gone)) {
			untrack(() => {
				openedAt = Date.now();
				choose();
			});
		}
		wasOpen = open;
	});

	$effect(() => {
		if (closeBookingsForm.open) sheetEl?.focus();
	});

	function close() {
		closeCloseBookingsForm();
		error = null;
	}

	function toggle(id: string) {
		checked = checked.includes(id) ? checked.filter((c) => c !== id) : [...checked, id];
	}

	const FAILED = 'Une erreur est survenue.';
	const refusal = (result: Awaited<ReturnType<typeof callAction>>) =>
		(result.type === 'failure' ? (result.data as { error?: string } | undefined)?.error : null) ?? FAILED;

	// Les deux actions de la feuille : un succès rend la réponse du serveur,
	// un échec montre son message dans la feuille.
	async function post(action: string, data: FormData): Promise<Record<string, unknown> | null> {
		submitting = true;
		error = null;
		try {
			const result = await callAction(`?/${action}`, data);
			error = requestFailure(result);
			if (error) return null;
			if (result.type !== 'success') {
				error = refusal(result);
				return null;
			}
			await refreshPage(toast);
			return result.data ?? {};
		} finally {
			submitting = false;
		}
	}

	/** « 19 h 00 et 21 h 15 », chaque heure d'un seul tenant. */
	const hoursOf = (list: StaffBookingSeating[]) =>
		wholeHours(new Intl.ListFormat('fr-FR').format(list.map(timeLabel)));
	const mealWithArticle = (kind: 'lunch' | 'dinner') => (kind === 'lunch' ? 'le déjeuner' : 'le dîner');
	const mealOfDay = (s: StaffBookingSeating) =>
		`${kindLabel(s.serviceKind)} du ${formatDayKey(s.dayDate, 'fr', { day: 'numeric', month: 'long' })}`;

	type Closure = { eventId: string; meal: string; hours: string; ids: string[]; closedAt: string };

	/**
	 * « Rouvrir » du message : les seules séances que ce geste a fermées. La
	 * feuille est partie, et la page a pu changer : tout est dit par message.
	 */
	async function takeBack(closure: Closure) {
		const data = new FormData();
		for (const id of closure.ids) data.append('seatingId', id);
		data.set('closedAt', closure.closedAt);
		const result = await callAction(`/staff/events/${closure.eventId}?/reopenBookings`, data);
		const failure = requestFailure(result);
		const again = { label: 'Rouvrir', run: () => takeBack(closure) };
		if (failure) return toast.error(closure.meal, failure, 10_000, again);
		if (result.type === 'redirect') return;
		if (result.type !== 'success') return toast.error(closure.meal, refusal(result), 8000);
		const count = (result.data as { reopened: string[] }).reopened.length;
		if (count === closure.ids.length) {
			toast.success('Réservations rouvertes', `${closure.meal} · ${closure.hours}`);
		} else {
			toast.warning(
				closure.meal,
				count === 0
					? 'Rien n’a été rouvert : les séances ont changé entre-temps.'
					: 'Une séance a changé entre-temps : elle reste fermée.',
				10_000
			);
		}
		await refreshPage(toast);
	}

	async function submitClose(event: SubmitEvent) {
		event.preventDefault();
		// Lus avant l'envoi : la page relue ne les montrera plus ouvertes.
		const asked = selected;
		const meal = service;
		const open = meal.filter(closable);
		const data = new FormData();
		for (const s of asked) data.append('seatingId', s.id);
		const answer = await post('closeBookings', data);
		if (!answer) return;
		close();

		const ids = (answer.closed ?? []) as string[];
		const name = mealOfDay(meal[0]);
		// Une séance restée ouverte : « Dîner fermé » le laisserait croire tout fermé.
		const partly = open.some((s) => !asked.includes(s));
		const title = partly
			? `${name} : fermé aux réservations à ${hoursOf(asked)}`
			: `${name} fermé aux réservations`;
		// Un collègue a tout fermé entre-temps : rien à rouvrir pour ce geste.
		if (ids.length === 0) return toast.success(title, 'C’était déjà fait.');

		const closure = {
			eventId: page.params.id ?? '',
			meal: name,
			hours: hoursOf(asked.filter((s) => ids.includes(s.id))),
			ids,
			closedAt: String(answer.closedAt)
		};
		toast.success(title, '', 10_000, { label: 'Rouvrir', run: () => takeBack(closure) });
	}

	async function submitReopen(event: SubmitEvent, s: StaffBookingSeating) {
		event.preventDefault();
		const data = new FormData();
		data.set('seatingId', s.id);
		if (await post('reopenBookings', data)) {
			toast.success('Réservations rouvertes', 'La séance reprend les réservations en ligne.');
		}
	}

	const BTN =
		'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
	const LABEL = 'block text-sm font-medium text-foreground';
	const SELECT =
		'flex min-h-11 items-center justify-between gap-2 rounded-md border border-border-input bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
</script>

{#if closeBookingsForm.open}
	<div
		class="fixed inset-0 z-[59] bg-black/50"
		transition:fade={{ duration: motion(150) }}
		onclick={close}
		aria-hidden="true"
		data-no-swipe
	></div>
	<div
		bind:this={sheetEl}
		{@attach holdTab}
		role="dialog"
		aria-modal="true"
		aria-label="Fermer aux réservations"
		tabindex="-1"
		class="back-office fixed inset-x-0 bottom-0 z-[60] mx-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-border-card bg-background p-4 [@media(display-mode:standalone)]:pb-8 shadow-lg"
		transition:fly={{ y: 320, duration: motion(250), easing: cubicOut }}
		onkeydown={(event) => event.key === 'Escape' && close()}
		data-no-swipe
	>
		<header class="mb-3 flex items-center justify-between gap-3">
			<h2 class="text-lg font-semibold text-foreground">Fermer aux réservations</h2>
			<button
				type="button"
				onclick={close}
				aria-label="Fermer"
				class="-mr-2 flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<X class="size-5" aria-hidden="true" />
			</button>
		</header>

		{#if seatings.length === 0}
			<p class="text-sm text-muted-foreground">Aucune séance à fermer pour le moment.</p>
		{:else}
			<form method="POST" action="?/closeBookings" class="space-y-4" onsubmit={submitClose}>
				{#if isAdmin && days.length > 1}
					<div>
						<label class={LABEL} for="{uid}-day">Jour</label>
						<select
							id="{uid}-day"
							bind:value={dayDate}
							onchange={() => {
								serviceId = services[0]?.[0] ?? '';
								checked = [];
							}}
							class="min-h-11 w-full rounded-md border border-border-input bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none"
						>
							{#each days as [d] (d)}
								<option value={d}>{dayLabel(d)}</option>
							{/each}
						</select>
					</div>
				{/if}

				{#if services.length > 1}
					<div>
						<span class={LABEL}>Service</span>
						<div class="mt-1 grid grid-cols-2 gap-2">
							{#each services as [id, list] (id)}
								<button
									type="button"
									class={SELECT + (serviceId === id ? ' border-foreground font-semibold' : '')}
									aria-pressed={serviceId === id}
									onclick={() => {
										serviceId = id;
										checked = [];
									}}
								>
									{kindLabel(list[0].serviceKind)}
								</button>
							{/each}
						</div>
					</div>
				{/if}

				<fieldset class="space-y-2">
					<legend class={LABEL}>Séances</legend>
					<label class="flex min-h-11 items-center gap-3 text-sm text-foreground">
						<input
							type="checkbox"
							bind:checked={whole}
							onchange={() => (checked = [])}
							class="size-5 accent-foreground"
						/>
						Tout le service ({kindLabel(service[0]?.serviceKind ?? 'dinner')})
					</label>
					{#if !whole}
						<div class="space-y-1 pl-8">
							{#each service as s (s.id)}
								<label class="flex min-h-11 items-center gap-3 text-sm text-foreground">
									<input
										type="checkbox"
										checked={checked.includes(s.id) && closable(s)}
										disabled={!closable(s)}
										onchange={() => toggle(s.id)}
										class="size-5 accent-foreground"
									/>
									<span class="tabular-nums">{timeLabel(s)}</span>
									{#if !closable(s)}
										<span class="text-xs font-medium text-foreground-alt">{s.closed ? 'Fermée' : 'Terminée'}</span>
									{/if}
								</label>
							{/each}
						</div>
					{/if}
				</fieldset>

				<SheetMessage message={error} />

				<button
					type="submit"
					disabled={submitting || selected.length === 0}
					class={BTN + ' w-full border-foreground bg-foreground py-2 text-background disabled:opacity-50'}
				>
					{#if submitting}
						<LoaderCircle class="size-4 shrink-0 animate-spin" aria-hidden="true" />
					{:else}
						<Lock class="size-4 shrink-0" aria-hidden="true" />
					{/if}
					{#if service.length === 0}
						Fermer aux réservations
					{:else}
						<span>
							Fermer {mealWithArticle(service[0].serviceKind)}{selected.length > 0
								? ` (${hoursOf(selected)})`
								: ''}
						</span>
					{/if}
				</button>
			</form>

			<!-- Les séances déjà fermées se rouvrent une à une. -->
			{#if seatings.filter((s) => s.closed).length > 0}
				<div class="mt-4 border-t border-border-card pt-4">
					<h3 class="mb-2 text-sm font-semibold text-foreground">Séances fermées</h3>
					<ul class="space-y-1">
						{#each seatings.filter((s) => s.closed) as s (s.id)}
							<li class="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground">
								<span>
									<span class="text-muted-foreground">{kindLabel(s.serviceKind)} ·</span>
									<span class="tabular-nums">{timeLabel(s)}</span>
									{#if isAdmin && days.length > 1}
										<span class="text-muted-foreground"> · {dayLabel(s.dayDate)}</span>
									{/if}
								</span>
								<form
									method="POST"
									action="?/reopenBookings"
									onsubmit={(event) => submitReopen(event, s)}
								>
									<input type="hidden" name="seatingId" value={s.id} />
									<button
										type="submit"
										disabled={submitting}
										class={BTN + ' min-h-9 px-3 border-border-input text-foreground'}
									>
										<LockOpen class="size-4" aria-hidden="true" />
										Rouvrir
									</button>
								</form>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		{/if}
	</div>
{/if}
