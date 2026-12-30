<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { ArrowDown, ArrowUp, Edit, Eye, EyeOff, Tag, Trash2 } from '@lucide/svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import RowActions from '#lib/components/admin/RowActions.svelte';
	import type { RowActionItem } from '#lib/components/admin/row-actions.ts';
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
			toast.success(success ?? 'Catégorie créée');
		}
	});
	const edit = sending({
		says: 'text',
		reset: false,
		done: ({ success }) => {
			editDialogOpen = false;
			emptyKeptText(keyOf(editingId));
			toast.success(success ?? 'Catégorie mise à jour');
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
		done: ({ success }) => toast.success(success ?? 'Ordre des catégories enregistré')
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
	const rowButton = 'inline-flex size-11 items-center justify-center rounded-full transition-colors cursor-pointer';
	const actionsOf = (category: Category): RowActionItem[] => [
		{ label: 'Modifier', icon: Edit, run: (from) => openEditDialog(category, from) },
		{ label: 'Supprimer', icon: Trash2, danger: true, run: (from) => askDelete(category, from) }
	];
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
			title={name}
			class="{rowButton} {off ? 'cursor-not-allowed! opacity-30' : 'text-foreground-alt hover:text-foreground hover:bg-muted'}"
		>
			{#if direction === 'up'}<ArrowUp size={18} aria-hidden="true" />{:else}<ArrowDown size={18} aria-hidden="true" />{/if}
		</button>
	</form>
{/snippet}

{#snippet arrows(category: Category, index: number)}
	<div class="flex gap-1">
		{@render arrow(category, 'up', index === 0)}
		{@render arrow(category, 'down', index === categories.length - 1)}
	</div>
{/snippet}

{#if categories.length === 0}
	<div class="rounded-[1.625rem] bg-muted p-12 text-center">
		<Tag size={40} strokeWidth={1.5} class="mx-auto mb-4 text-muted-foreground" />
		<h2 class="text-xl font-semibold text-foreground mb-2">Aucune catégorie pour le moment</h2>
		<p class="text-muted-foreground">Créez votre première catégorie pour organiser vos talents</p>
	</div>
{:else}
	<!-- One line a category, in the order of the site: its name over its English name, how many
	     talents and whether it shows, then the two arrows that move it and the ⋮. -->
	<ul aria-label="Catégories" class="border-t border-foreground/10">
		{#each categories as category, index (category.id)}
			<li class="grid min-h-[3.75rem] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 border-b border-foreground/10 px-1 py-2 lg:gap-x-5 lg:px-3">
				<div class="min-w-0">
					<!-- A heading, in the letters of the titles: a screen reader lists the categories by it. -->
					<h2 class="truncate text-[1.1875rem] leading-snug text-foreground">{category.displayNameFr}</h2>
					<p class="truncate text-[0.9rem] leading-snug text-muted-foreground">
						<span class="note max-sm:hidden">{category.displayNameEn}</span>
						<span class="note whitespace-nowrap">{countOf(category)}</span>
						<!-- Hidden is said in ink: the site does not show it. -->
						<span class="note whitespace-nowrap {category.published ? '' : 'font-medium text-foreground'}">
							{#if category.published}
								<Eye size={13} class="mr-0.5 inline align-[-0.1em]" aria-hidden="true" />Publié
							{:else}
								<EyeOff size={13} class="mr-0.5 inline align-[-0.1em]" aria-hidden="true" />Masqué
							{/if}
						</span>
					</p>
				</div>
				{@render arrows(category, index)}
				<div class="-mr-2">
					<RowActions name={category.displayNameFr} list="talent-categories" actions={actionsOf(category)} />
				</div>
			</li>
		{/each}
	</ul>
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

<style>
	/* A dot between two things said of a category. */
	.note:not(:last-child)::after {
		content: '·';
		margin-inline: 0.45em 0.2em;
		font-weight: 400;
		color: var(--muted-foreground);
	}
</style>
