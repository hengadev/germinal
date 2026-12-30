<script module lang="ts">
	// Extras section of the « Menus & tarifs » tab (issue 067): what the
	// Event offers alongside its meals. Fields only: the host page owns the
	// drafts list and the <form>; this editor posts its payload as `extras`
	// and exposes `firstBlockingField()` for the host to call before
	// submitting.
	import type { EditorEventExtra } from '#lib/types/pricing-editor.ts';

	/** An extra as edited; `key` keeps its row while extras are reordered. */
	export interface DraftExtra {
		key: string;
		id: string | null;
		nameEn: string;
		nameFr: string;
		descriptionEn: string;
		descriptionFr: string;
		/** Price in major units as typed. */
		price: number | null;
		unit: 'per_person' | 'per_unit';
		/** Stock as typed; null for an unlimited extra. */
		stock: number | null;
		active: boolean;
		/** True once booked: the row cannot be deleted, only deactivated. */
		booked: boolean;
	}

	let nextKey = 0;

	export function toDraftExtras(pricing: { extras?: EditorEventExtra[] } | undefined): DraftExtra[] {
		return (pricing?.extras ?? []).map((extra) => ({
			key: extra.id,
			id: extra.id,
			nameEn: extra.nameEn,
			nameFr: extra.nameFr,
			descriptionEn: extra.descriptionEn ?? '',
			descriptionFr: extra.descriptionFr ?? '',
			price: extra.priceAmount / 100,
			unit: extra.unit,
			stock: extra.stock,
			active: extra.active,
			booked: extra.booked,
		}));
	}

	export function newExtraKey(): string {
		return `new-${nextKey++}`;
	}
</script>

<script lang="ts">
	import { AlertTriangle, ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/svelte';
	import AmountField from '#lib/components/AmountField.svelte';
	import EnglishVersion from '#lib/components/admin/EnglishVersion.svelte';

	let {
		extras = $bindable(),
		currency,
		refused = false,
	}: {
		extras: DraftExtra[];
		/** The Event's currency (issue 042): every extra's price is in it. */
		currency: string;
		/** A save was refused: what is missing is said under its field. */
		refused?: boolean;
	} = $props();
	const uid = $props.id();

	const INPUT_CLASS =
		'w-full px-3 py-2 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
	const LABEL_CLASS = 'block text-xs font-medium text-foreground-alt mb-1';

	function isBlank(value: number | null | undefined | ''): boolean {
		return value === null || value === undefined || value === '';
	}

	function isValidPrice(price: number | null): boolean {
		return price !== null && Number.isFinite(price) && price >= 0 && Math.abs(Math.round(price * 100) - price * 100) < 1e-6;
	}

	/** A typed stock is a whole number, zero or more. */
	function isValidStock(stock: number | null): boolean {
		return stock !== null && Number.isInteger(stock) && stock >= 0;
	}

	function addExtra() {
		extras.push({
			key: newExtraKey(),
			id: null,
			nameEn: '',
			nameFr: '',
			descriptionEn: '',
			descriptionFr: '',
			price: null,
			unit: 'per_person',
			stock: null,
			active: true,
			booked: false,
		});
	}

	function removeExtra(index: number) {
		extras.splice(index, 1);
	}

	function moveExtra(index: number, delta: number) {
		const next = index + delta;
		if (next < 0 || next >= extras.length) return;
		const [extra] = extras.splice(index, 1);
		extras.splice(next, 0, extra);
	}


	const payload = $derived(
		JSON.stringify({
			extras: extras.map((extra) => ({
				key: extra.key,
				id: extra.id,
				nameEn: extra.nameEn.trim(),
				nameFr: extra.nameFr.trim(),
				descriptionEn: extra.descriptionEn.trim() || null,
				descriptionFr: extra.descriptionFr.trim() || null,
				// An invalid price or stock is caught before posting.
				priceAmount: isBlank(extra.price) || !isValidPrice(extra.price) ? -1 : Math.round((extra.price as number) * 100),
				unit: extra.unit,
				stock: !isBlank(extra.stock) && !isValidStock(extra.stock) ? -1 : extra.stock,
				active: extra.active,
			})),
		})
	);

	/** First extra field that blocks the save, with the message to show. */
	export function firstBlockingField(): { id: string; message: string } | null {
		for (const [index, extra] of extras.entries()) {
			const label = extra.nameFr.trim() || `l’extra ${index + 1}`;
			if (!extra.nameFr.trim()) {
				return { id: `${uid}-extra-${extra.key}-nameFr`, message: `« ${label} » doit avoir un nom en français.` };
			}
			if (!isValidPrice(extra.price)) {
				return { id: `${uid}-extra-${extra.key}-price`, message: `Prix invalide pour « ${label} » : saisissez un montant positif ou nul, au centime près.` };
			}
			if (!isBlank(extra.stock) && !isValidStock(extra.stock)) {
				return { id: `${uid}-extra-${extra.key}-stock`, message: `Stock invalide pour « ${label} » : un nombre entier positif ou nul, ou vide pour un stock illimité.` };
			}
		}
		return null;
	}

	/** Go to an Extra's field, its English block opened if folded. */
	export function reveal(key: string, field: string) {
		const input = document.getElementById(`${uid}-extra-${key}-${field}`);
		const folded = input?.closest('details');
		if (folded) folded.open = true;
		input?.focus();
	}
</script>

<section class="bg-background rounded-lg border border-border-card" aria-labelledby="{uid}-title">
	<header class="p-4 lg:p-6 border-b border-border-card">
		<h2 id="{uid}-title" class="text-lg font-semibold text-foreground">Extras</h2>
		<p class="text-sm text-muted-foreground">
			Ce que l’événement propose en plus des repas — accords mets-vins, ateliers… Le prix est dans la
			devise de l’événement ({currency}), par personne ou à l’unité. Un extra déjà réservé ne peut plus
			être supprimé : désactivez-le pour le retirer de la vente.
		</p>
	</header>

	<input type="hidden" name="extras" value={payload} />

	{#if extras.length === 0}
		<div class="px-4 lg:px-6 py-8 text-center">
			<p class="text-sm text-muted-foreground">Aucun extra pour le moment.</p>
			<button
				type="button"
				onclick={addExtra}
				class="mt-3 inline-flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg border border-border-input text-foreground-alt hover:bg-muted cursor-pointer"
			>
				<Plus size={16} /> Ajouter un extra
			</button>
		</div>
	{:else}
		<div class="divide-y divide-border-card">
			{#each extras as extra, index (extra.key)}
				<div class="px-4 lg:px-6 py-4 space-y-3 {!extra.active ? 'opacity-70' : ''}">
					<div class="flex items-center gap-2">
						<p class="text-sm font-medium text-foreground">Extra {index + 1}{extra.booked ? ' · déjà réservé' : ''}</p>
						<div class="ml-auto flex items-center gap-1">
							<button
								type="button"
								onclick={() => moveExtra(index, -1)}
								disabled={index === 0}
								aria-label="Monter cet extra"
								title={index === 0 ? undefined : 'Monter'}
								class="inline-flex items-center justify-center size-8 rounded-md text-foreground-alt hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
							>
								<ArrowUp size={16} />
							</button>
							<button
								type="button"
								onclick={() => moveExtra(index, 1)}
								disabled={index === extras.length - 1}
								aria-label="Descendre cet extra"
								title={index === extras.length - 1 ? undefined : 'Descendre'}
								class="inline-flex items-center justify-center size-8 rounded-md text-foreground-alt hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
							>
								<ArrowDown size={16} />
							</button>
							<button
								type="button"
								onclick={() => removeExtra(index)}
								disabled={extra.booked}
								aria-label="Supprimer cet extra"
								title={extra.booked ? 'Déjà réservé : désactivez-le plutôt.' : 'Supprimer'}
								class="inline-flex items-center justify-center size-8 rounded-md text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 disabled:text-muted-foreground disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer"
							>
								<Trash2 size={16} />
							</button>
						</div>
					</div>

					<div class="grid gap-3 sm:grid-cols-2">
						<div>
							<label for="{uid}-extra-{extra.key}-nameFr" class={LABEL_CLASS}>Nom (français)</label>
							<input id="{uid}-extra-{extra.key}-nameFr" type="text" maxlength="255" bind:value={extra.nameFr} aria-invalid={refused && !extra.nameFr.trim() ? 'true' : undefined} aria-describedby="{uid}-extra-{extra.key}-name-refusal" class={INPUT_CLASS} />
							<!-- Its place is kept from the start: a refusal moves nothing. -->
							<p id="{uid}-extra-{extra.key}-name-refusal" aria-live="polite" class="min-h-4 pt-1 text-xs leading-4 text-red-700 dark:text-red-300">
								{refused && !extra.nameFr.trim() ? 'Un extra doit avoir un nom en français.' : ''}
							</p>
						</div>
						<EnglishVersion>
							<div>
								<label for="{uid}-extra-{extra.key}-nameEn" class={LABEL_CLASS}>Nom (anglais)</label>
								<input id="{uid}-extra-{extra.key}-nameEn" type="text" maxlength="255" bind:value={extra.nameEn} class={INPUT_CLASS} />
							</div>
						</EnglishVersion>
					</div>

					<div class="grid gap-3 sm:grid-cols-2">
						<div>
							<label for="{uid}-extra-{extra.key}-descriptionFr" class={LABEL_CLASS}>Description (français, facultative)</label>
							<textarea id="{uid}-extra-{extra.key}-descriptionFr" rows="2" bind:value={extra.descriptionFr} class="{INPUT_CLASS} resize-y"></textarea>
						</div>
						<EnglishVersion>
							<div>
								<label for="{uid}-extra-{extra.key}-descriptionEn" class={LABEL_CLASS}>Description (anglais, facultative)</label>
								<textarea id="{uid}-extra-{extra.key}-descriptionEn" rows="2" bind:value={extra.descriptionEn} class="{INPUT_CLASS} resize-y"></textarea>
							</div>
						</EnglishVersion>
					</div>

					<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-start">
						<div>
							<label for="{uid}-extra-{extra.key}-price" class={LABEL_CLASS}>Prix, {currency}</label>
							<AmountField
								id="{uid}-extra-{extra.key}-price"
								bind:value={extra.price}
								aria-invalid={!isValidPrice(extra.price) ? 'true' : undefined}
								class={INPUT_CLASS}
							/>
						</div>
						<div>
							<label for="{uid}-extra-{extra.key}-unit" class={LABEL_CLASS}>Unité</label>
							<select id="{uid}-extra-{extra.key}-unit" bind:value={extra.unit} class={INPUT_CLASS}>
								<option value="per_person">Par personne</option>
								<option value="per_unit">À l’unité</option>
							</select>
						</div>
						<div>
							<label for="{uid}-extra-{extra.key}-stock" class={LABEL_CLASS}>Stock total (facultatif)</label>
							<input
								id="{uid}-extra-{extra.key}-stock"
								type="number"
								inputmode="numeric"
								min="0"
								step="1"
								bind:value={extra.stock}
								aria-invalid={!isBlank(extra.stock) && !isValidStock(extra.stock) ? 'true' : undefined}
								placeholder="illimité"
								class={INPUT_CLASS}
							/>
						</div>
						<label class="flex items-center gap-2 text-sm text-foreground lg:pt-7 cursor-pointer">
							<input type="checkbox" bind:checked={extra.active} class="size-4" />
							En vente
						</label>
					</div>

					{#if extra.booked && !extra.active}
						<p class="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
							<AlertTriangle size={14} class="shrink-0" />
							Cet extra a déjà été réservé : il reste sur les réservations passées, mais n’est plus proposé.
						</p>
					{/if}
				</div>
			{/each}
		</div>
		<div class="p-4 lg:p-6 border-t border-border-card">
			<button
				type="button"
				onclick={addExtra}
				class="inline-flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg border border-border-input text-foreground-alt hover:bg-muted cursor-pointer"
			>
				<Plus size={16} /> Ajouter un extra
			</button>
		</div>
	{/if}
</section>
