<script lang="ts">
	import { enhance } from '$app/forms';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import { page } from '$app/state';
	import { ArrowDown, ArrowUp, Edit, Eye, EyeOff, Tag, Trash2 } from '@lucide/svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { emptyKeptText, keptText } from '#lib/utils/kept-text.svelte.ts';
	import { sending } from '#lib/utils/sending.svelte.ts';

	const toast = getToastContext();
	// The English name is generated from the French when translation is on.
	const englishAuto = $derived(page.data.englishAuto === true);

	interface Category {
		id: string;
		displayNameEn: string;
		displayNameFr: string;
		published: boolean;
		talentCount?: number;
	}

	/** What a window asks of a category. */
	interface Draft {
		displayNameFr: string;
		displayNameEn: string;
		published: boolean;
	}

	let { categories, createDialogOpen = $bindable(false) }: { categories: Category[]; createDialogOpen?: boolean } = $props();

	const NEW = 'talent-category-new';
	const keyOf = (id: string) => `talent-category-${id}`;

	// A window closed by accident keeps what was typed in it: « Annuler » empties it.
	const newDraft = $derived(keptText<Draft>(NEW, () => ({ displayNameFr: '', displayNameEn: '', published: true })));

	let editDialogOpen = $state(false);
	let editingId = $state('');
	const editing = $derived(categories.find((category) => category.id === editingId));
	// Only what was typed is kept: the rest is what is stored, as it is now.
	const editDraft = $derived.by((): Draft | null => {
		const stored = editing;
		if (!stored) return null;
		const typed = keptText<Partial<Draft>>(keyOf(stored.id), () => ({ displayNameFr: undefined, displayNameEn: undefined, published: undefined }));
		return {
			get displayNameFr() { return typed.displayNameFr ?? stored.displayNameFr; },
			set displayNameFr(value) { typed.displayNameFr = value; },
			get displayNameEn() { return typed.displayNameEn ?? stored.displayNameEn; },
			set displayNameEn(value) { typed.displayNameEn = value; },
			get published() { return typed.published ?? stored.published; },
			set published(value) { typed.published = value; }
		};
	});

	const create = sending({
		says: 'once',
		reset: false,
		done: ({ success }) => {
			createDialogOpen = false;
			emptyKeptText(NEW);
			toast.success('Succès', success ?? 'Catégorie créée');
		}
	});
	const edit = sending({
		says: 'text',
		reset: false,
		done: ({ success }) => {
			editDialogOpen = false;
			emptyKeptText(keyOf(editingId));
			toast.success('Succès', success ?? 'Catégorie mise à jour');
		}
	});
	// What went wrong stays in its window until the next try, or the next opening.
	$effect(() => {
		if (createDialogOpen) create.clear();
	});
	$effect(() => {
		if (editDialogOpen) edit.clear();
	});

	const order = sending({
		says: 'button',
		toast,
		reset: false,
		// An arrow that is switched off keeps the keyboard, so it is not `disabled`.
		before: ({ submitter }) => submitter?.getAttribute('aria-disabled') !== 'true',
		done: ({ success }) => toast.success('Succès', success ?? 'Ordre des catégories enregistré')
	});

	function openEditDialog(category: Category, from: EventTarget | null) {
		// Safari does not give a button the keyboard at a click: the window gives it back.
		if (from instanceof HTMLElement) from.focus({ preventScroll: true });
		editingId = category.id;
		editDialogOpen = true;
	}

	let question = $state<Question>();
	/** A category that Talents are in: it is not deleted, and the window says so. */
	let inUse = $state.raw<Category | null>(null);
	let inUseOpen = $state(false);

	function inUseText({ displayNameFr, talentCount = 0 }: Category) {
		return talentCount > 1
			? `${talentCount} talents sont dans « ${displayNameFr} ». Une catégorie qui a des talents ne peut pas être supprimée : ils y restent. Pour la supprimer, donnez d’abord à chacun une autre catégorie, sur sa page.`
			: `1 talent est dans « ${displayNameFr} ». Une catégorie qui a des talents ne peut pas être supprimée : il y reste. Pour la supprimer, donnez-lui d’abord une autre catégorie, sur sa page.`;
	}

	function askDelete(category: Category, from: EventTarget | null) {
		if (category.talentCount) {
			if (from instanceof HTMLElement) from.focus({ preventScroll: true });
			inUse = category;
			inUseOpen = true;
			return;
		}
		question?.ask(
			{
				title: 'Supprimer la catégorie',
				text: `Aucun talent n’est dans « ${category.displayNameFr} ». Cette action ne peut pas être annulée.`,
				confirm: 'Supprimer la catégorie',
				doing: 'Suppression…',
				action: '?/deleteCategory',
				fields: { id: category.id },
				saved: 'Catégorie supprimée'
			},
			from
		);
	}

	const countOf = ({ talentCount = 0 }: Category) => `${talentCount} ${talentCount > 1 ? 'talents' : 'talent'}`;
	const rowButton = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors cursor-pointer';
	const input = 'w-full px-4 py-2.5 border border-border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm';
</script>

{#snippet arrow(category: Category, direction: 'up' | 'down', off: boolean)}
	{@const name = direction === 'up' ? 'Monter' : 'Descendre'}
	<form method="POST" action="?/moveCategory" use:enhance={order.enhance}>
		<input type="hidden" name="id" value={category.id} />
		<input type="hidden" name="direction" value={direction} />
		<button
			type="submit"
			aria-disabled={off}
			aria-label="{name} « {category.displayNameFr} »"
			class="{rowButton} border border-border-input {off ? 'cursor-not-allowed! opacity-40' : 'text-foreground-alt hover:text-foreground hover:bg-muted'}"
		>
			{#if direction === 'up'}<ArrowUp size={16} aria-hidden="true" />{:else}<ArrowDown size={16} aria-hidden="true" />{/if}
			{name}
		</button>
	</form>
{/snippet}

{#snippet arrows(category: Category, index: number)}
	<div class="flex flex-wrap gap-2">
		{@render arrow(category, 'up', index === 0)}
		{@render arrow(category, 'down', index === categories.length - 1)}
	</div>
{/snippet}

{#snippet status(published: boolean)}
	{#if published}
		<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-green-50 text-green-700 rounded-full">
			<Eye size={14} aria-hidden="true" /> Publié
		</span>
	{:else}
		<span class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-muted text-foreground-alt rounded-full">
			<EyeOff size={14} aria-hidden="true" /> Masqué
		</span>
	{/if}
{/snippet}

{#snippet actions(category: Category)}
	<button type="button" onclick={(e) => openEditDialog(category, e.currentTarget)} class="{rowButton} text-foreground-alt hover:text-foreground hover:bg-muted">
		<Edit size={16} aria-hidden="true" />
		Modifier
	</button>
	<button type="button" data-asks="delete-category" onclick={(e) => askDelete(category, e.currentTarget)} class="{rowButton} text-red-700 dark:text-red-300 hover:bg-muted">
		<Trash2 size={16} aria-hidden="true" />
		Supprimer
	</button>
{/snippet}

{#if categories.length === 0}
	<div class="bg-background rounded-lg border border-border-card p-12 text-center">
		<Tag size={48} class="mx-auto mb-4 text-muted-foreground" />
		<h2 class="text-xl font-semibold text-foreground mb-2">Aucune catégorie pour le moment</h2>
		<p class="text-muted-foreground">Créez votre première catégorie pour organiser vos talents</p>
	</div>
{:else}
	<!-- Table view for desktop -->
	<SlidingBox label="Catégories" class="bg-background rounded-lg border border-border-card hidden lg:block">
		<table class="w-full">
			<thead class="bg-muted border-b border-border-card">
				<tr>
					{#each ['Catégorie', 'Talents', 'Ordre', 'Statut'] as heading (heading)}
						<th class="px-3 xl:px-4 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">{heading}</th>
					{/each}
					<th class="px-3 xl:px-4 py-4 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Actions</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border-card">
				{#each categories as category, index (category.id)}
					<tr class="hover:bg-muted transition-colors">
						<td class="px-3 xl:px-4 py-3">
							<div class="font-medium text-foreground">{category.displayNameFr}</div>
							<div class="text-sm text-foreground-alt">{category.displayNameEn}</div>
						</td>
						<td class="px-3 xl:px-4 py-3 text-sm text-foreground-alt whitespace-nowrap">{countOf(category)}</td>
						<td class="px-3 xl:px-4 py-3">{@render arrows(category, index)}</td>
						<td class="px-3 xl:px-4 py-3">{@render status(category.published)}</td>
						<td class="px-3 xl:px-4 py-3">
							<div class="flex items-center justify-end gap-1">{@render actions(category)}</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</SlidingBox>

	<!-- Card view for mobile -->
	<div class="lg:hidden space-y-4">
		{#each categories as category, index (category.id)}
			<div class="bg-background rounded-lg border border-border-card p-4 space-y-3">
				<div class="min-w-0 break-words">
					<h2 class="font-semibold text-foreground">{category.displayNameFr}</h2>
					<p class="text-sm text-foreground-alt">{category.displayNameEn}</p>
				</div>
				<div class="flex flex-wrap items-center gap-2 text-sm text-foreground-alt">
					{@render status(category.published)}
					<span>{countOf(category)}</span>
				</div>
				{@render arrows(category, index)}
				<div class="flex flex-wrap justify-between gap-2 pt-3 border-t border-border-card">
					{@render actions(category)}
				</div>
			</div>
		{/each}
	</div>
{/if}

{#snippet fields(send: typeof create, of: string, draft: Draft)}
	<label for="{of}Fr" class="block text-sm font-medium text-foreground-alt mb-1">Nom</label>
	<input id="{of}Fr" name="displayNameFr" type="text" required maxlength="100" bind:value={draft.displayNameFr} class={input} />
	<FieldRefusal {send} name="displayNameFr" of="{of}Fr" />

	<label for="{of}En" class="block text-sm font-medium text-foreground-alt mb-1">Nom en anglais</label>
	<input
		id="{of}En"
		name="displayNameEn"
		type="text"
		required={!englishAuto}
		maxlength="100"
		placeholder={englishAuto ? 'Traduit depuis le français si vide' : ''}
		bind:value={draft.displayNameEn}
		class={input}
	/>
	<FieldRefusal {send} name="displayNameEn" of="{of}En" />

	<label class="flex min-h-11 items-center gap-3 text-sm font-medium text-foreground cursor-pointer">
		<input name="published" type="checkbox" value="true" bind:checked={draft.published} class="size-5 rounded border-border-input" />
		Afficher sur le site
	</label>
{/snippet}

{#snippet buttons(busy: boolean, doing: string, confirm: string, cancel: () => void)}
	<div class="flex flex-wrap justify-end gap-3 mt-4">
		<button type="button" onclick={cancel} class="min-h-11 px-5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium">
			Annuler
		</button>
		<SendButton {busy} {doing} class="min-h-11 px-5 bg-foreground text-background rounded-lg hover:opacity-90 transition-colors font-medium">
			{confirm}
		</SendButton>
	</div>
{/snippet}

<Modal bind:isOpen={createDialogOpen} title="Nouvelle catégorie">
	<form method="POST" action="?/createCategory" use:enhance={create.enhance}>
		{@render fields(create, 'newCategory', newDraft)}
		{@render buttons(create.busy, 'Création…', 'Créer la catégorie', () => {
			emptyKeptText(NEW);
			createDialogOpen = false;
		})}
		<SendProblem problem={create.problem} />
	</form>
</Modal>

<Modal bind:isOpen={editDialogOpen} title="Modifier la catégorie">
	{#if editDraft}
		<form method="POST" action="?/updateCategory" use:enhance={edit.enhance}>
			<input type="hidden" name="id" value={editingId} />
			{@render fields(edit, 'editCategory', editDraft)}
			{@render buttons(edit.busy, 'Enregistrement…', 'Enregistrer les modifications', () => {
				emptyKeptText(keyOf(editingId));
				editDialogOpen = false;
			})}
			<SendProblem problem={edit.problem} />
		</form>
	{/if}
</Modal>

<Modal bind:isOpen={inUseOpen} title="Cette catégorie a des talents" description={inUse ? inUseText(inUse) : ''}>
	<div class="flex justify-end">
		<button type="button" onclick={() => (inUseOpen = false)} class="min-h-11 px-5 border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium">
			Fermer
		</button>
	</div>
</Modal>

<Question bind:this={question} />
