<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { User, Briefcase, FileText, Link as LinkIcon, Tag } from '@lucide/svelte';
	import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import { mediaSending } from '#lib/utils/media-sending.svelte.ts';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
	import { guardForm } from '#lib/utils/leave-guard.svelte.ts';
	import type { ActionData, PageData } from './$types';
	import type { Media } from '#lib/types/media.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { raisesToasts } from '#lib/components/toast/bars.svelte.ts';
	import EnglishVersion, { setEnglishAuto } from '#lib/components/admin/EnglishVersion.svelte';

	let { data }: { data: PageData; form: ActionData } = $props();

	const toast = getToastContext();


	// The English of role, bio, quote and specialisations is generated

	// from the French on save, unless translation is off.

	setEnglishAuto(() => data.englishAuto ?? false);

	const englishAuto = data.englishAuto ?? false;

	let sent = '';
	const save = sending({
		says: 'text',
		before: () => {
			sent = entered();
		},
		done: async ({ success }) => {
			saved = sent;
			toast.success(success ?? 'Talent mis à jour');
			// In place of the form: a way back must not find it sent.
			await goto('/admin/talents', { replace: true });
			return false;
		}
	});

	let firstName = $state(data.talent.firstName);
	let lastName = $state(data.talent.lastName);
	let roleEn = $state(data.talent.roleEn || "");
	let roleFr = $state(data.talent.roleFr || "");
	let bioEn = $state(data.talent.bioEn || "");
	let bioFr = $state(data.talent.bioFr || "");
	let city = $state(data.talent.city || "");
	let country = $state(data.talent.country || "");
	let quoteEn = $state(data.talent.quoteEn || "");
	let quoteFr = $state(data.talent.quoteFr || "");
	let specializationsEn = $state<string[]>(
		data.talent.specializationsEn ? JSON.parse(data.talent.specializationsEn) : []
	);
	let specializationsFr = $state<string[]>(
		data.talent.specializationsFr ? JSON.parse(data.talent.specializationsFr) : []
	);
	let instagram = $state(data.talent.socialLinks?.instagram || '');
	let linkedin = $state(data.talent.socialLinks?.linkedin || '');
	let twitter = $state(data.talent.socialLinks?.twitter || '');
	let website = $state(data.talent.socialLinks?.website || '');
	let categoryId = $state(data.talent.categoryId || "");
	let published = $state(data.talent.published);

	// Media upload state
	const existingProfileMedia = data.talent.profileMedia
		? [data.talent.profileMedia]
		: [];
	let profileMediaId = $state(data.talent.profileMedia?.id ?? null);
	let mediaAction: 'unchanged' | 'replaced' | 'removed' = $state('unchanged');
	let newMediaId: string | null = $state(null);

	function handleUpload(media: Media[]) {
		if (media.length > 0) {
			newMediaId = media[0].id;
			mediaAction = 'replaced';
		}
	}

	function handleRemove(mediaId: string) {
		// The one just sent too: taken away, it must not be saved.
		if (profileMediaId === mediaId || newMediaId === mediaId) {
			mediaAction = profileMediaId ? 'removed' : 'unchanged';
			newMediaId = null;
		}
	}

	/** What the form would save, a textarea's ends of line aside. */
	function entered() {
		return JSON.stringify(
			[
				firstName, lastName, roleFr, roleEn, bioFr, bioEn, city, country, quoteFr, quoteEn,
				specializationsFr.filter((s) => s.trim()), specializationsEn.filter((s) => s.trim()),
				instagram, linkedin, twitter, website, categoryId, published, mediaAction, newMediaId
			],
			(_, value) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n') : value)
		);
	}
	let saved = $state.raw(entered());
	const guard = guardForm(() => entered() !== saved || mediaSending.busy);
</script>

<svelte:head>
	<title>{data.talent.firstName} {data.talent.lastName} · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
		<BackLink href="/admin/talents" />
		<div class="flex items-start gap-3 mb-8">
			<div>
				<h1 class="text-2xl font-semibold text-foreground mb-2">Modifier le talent</h1>
				<p class="text-muted-foreground">
					Modification de « {data.talent.firstName} {data.talent.lastName} »
				</p>
			</div>
		</div>

		<div class="bg-background rounded-lg border border-border-card p-6 lg:p-8">
			<!-- What Tab reaches is scrolled clear of the sticky button: for a textarea, the browser only brings its caret into sight. -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<form
				method="POST"
				use:enhance={save.enhance}
				onkeyup={({ key, target }) => key === 'Tab' && (target as Element).scrollIntoView({ block: 'nearest' })}
				class="space-y-6 max-lg:[&_:is(input,textarea,select,button,summary):not([type=submit])]:scroll-mb-24"
			>
				<p class="text-sm text-muted-foreground"><span class="text-red-700 dark:text-red-300" aria-hidden="true">*</span> obligatoire</p>
				<!-- Photo de profil Section -->
				<div class="form-section">
					<label class="block text-sm font-medium text-foreground-alt mb-2">
						Photo de profil
					</label>
					<p class="text-xs text-muted-foreground mb-3">
						{existingProfileMedia.length > 0 ? 'Remplacez ou supprimez la photo de profil actuelle' : 'Ajoutez une photo de profil pour ce talent'}
					</p>
					<MediaUpload
						mode="single"
						entityType="talent"
						existingMedia={existingProfileMedia}
						onUpload={handleUpload}
						onRemove={handleRemove}
					/>
					<input type="hidden" name="mediaAction" value={mediaAction} />
					<input type="hidden" name="existingMediaId" value={profileMediaId ?? ''} />
					<input type="hidden" name="newMediaId" value={newMediaId ?? ''} />
				</div>

				<!-- Name -->
				<div class="grid grid-cols-1 md:grid-cols-2 gap-6">
					<div>
						<label for="firstName" class="block text-sm font-medium text-foreground-alt mb-2">
							Prénom <span class="text-red-700 dark:text-red-300">*</span>
						</label>
						<div class="relative">
							<User
								size={18}
								class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
							/>
							<input
								id="firstName"
								name="firstName"
								type="text"
								bind:value={firstName}
								required
								placeholder="Sarah"
								class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
							/>
						</div>
						<FieldRefusal send={save} name="firstName" of="firstName" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
					</div>

					<div>
						<label for="lastName" class="block text-sm font-medium text-foreground-alt mb-2">
							Nom <span class="text-red-700 dark:text-red-300">*</span>
						</label>
						<div class="relative">
							<User
								size={18}
								class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
							/>
							<input
								id="lastName"
								name="lastName"
								type="text"
								bind:value={lastName}
								required
								placeholder="Johnson"
								class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
							/>
						</div>
						<FieldRefusal send={save} name="lastName" of="lastName" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
					</div>
				</div>

				<!-- Role (French) -->
				<div>
					<label for="roleFr" class="block text-sm font-medium text-foreground-alt mb-2">
						Rôle <span class="text-red-700 dark:text-red-300">*</span>
					</label>
					<div class="relative">
						<Briefcase
							size={18}
							class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
						/>
						<input
							id="roleFr"
							name="roleFr"
							type="text"
							bind:value={roleFr}
							required
							placeholder="Chanteur principal et auteur-compositeur"
							class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
						/>
					</div>
					<FieldRefusal send={save} name="roleFr" of="roleFr" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
				</div>

				<!-- Bio (French) -->
				<div>
					<label for="bioFr" class="block text-sm font-medium text-foreground-alt mb-2">
						Bio <span class="text-red-700 dark:text-red-300">*</span>
					</label>
					<div class="relative">
						<FileText
							size={18}
							class="absolute left-3 top-3 text-muted-foreground"
						/>
						<textarea
							id="bioFr"
							name="bioFr"
							bind:value={bioFr}
							required
							rows="5"
							placeholder="Parlez-nous de ce talent..."
							class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-none"
						></textarea>
					</div>
					<FieldRefusal send={save} name="bioFr" of="bioFr" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
				</div>

				<!-- Category Selection -->
				<div>
					<label for="categoryId" class="block text-sm font-medium text-foreground-alt mb-2">
						Catégorie
					</label>
					<div class="relative">
						<Tag
							size={18}
							class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
						/>
						<select
							id="categoryId"
							name="categoryId"
							bind:value={categoryId}
							class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent appearance-none bg-background"
						>
							<option value="">Aucune catégorie</option>
							{#each (data.categories || []) as category}
								<option value={category.id}>{category.displayNameFr} ({category.displayNameEn})</option>
							{/each}
						</select>
					</div>
					<FieldRefusal send={save} name="categoryId" of="categoryId" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
					<p class="mt-1 text-xs text-muted-foreground">
						Lier ce talent à une catégorie existante
					</p>
				</div>

				<!-- Location -->
				<div class="space-y-4">
					<h2 class="text-sm font-medium text-foreground-alt">Emplacement</h2>
					<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
						<div>
							<label for="city" class="block text-sm font-medium text-foreground-alt mb-2">
								Ville
							</label>
							<input
								id="city"
								name="city"
								type="text"
								bind:value={city}
								placeholder="Tokyo"
								class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
							/>
							<FieldRefusal send={save} name="city" of="city" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
						</div>
						<div>
							<label for="country" class="block text-sm font-medium text-foreground-alt mb-2">
								Pays
							</label>
							<input
								id="country"
								name="country"
								type="text"
								bind:value={country}
								placeholder="Japon"
								class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
							/>
							<FieldRefusal send={save} name="country" of="country" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
						</div>
					</div>
				</div>

				<!-- Quote (French) -->
				<div>
					<label for="quoteFr" class="block text-sm font-medium text-foreground-alt mb-2">
						Citation personnelle
					</label>
					<textarea
						id="quoteFr"
						name="quoteFr"
						bind:value={quoteFr}
						rows="2"
						placeholder="Une citation significative ou une phrase accrocheuse..."
						class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-none"
					></textarea>
				</div>

				<!-- Specializations (French) -->
				<div>
					<label class="block text-sm font-medium text-foreground-alt mb-2">
						Spécialisations
					</label>
					<p class="text-xs text-muted-foreground mb-3">Ajoutez jusqu'à 5 spécialisations</p>

					<div class="space-y-2">
						{#each specializationsFr as spec, i}
							<div class="flex gap-2">
								<input
									type="text"
									bind:value={specializationsFr[i]}
									placeholder="ex : Installation audio spatiale"
									class="flex-1 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
								/>
								<button
									type="button"
									onclick={() => specializationsFr = specializationsFr.filter((_, idx) => idx !== i)}
									class="px-3 py-2 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 rounded-lg transition-colors"
								>
									Supprimer
								</button>
							</div>
						{/each}

						{#if specializationsFr.length < 5}
							<button
								type="button"
								onclick={() => specializationsFr = [...specializationsFr, ""]}
								class="text-sm text-foreground-alt hover:text-foreground font-medium"
							>
								+ Ajouter une spécialisation
							</button>
						{/if}
					</div>

					<input type="hidden" name="specializationsFr" value={JSON.stringify(specializationsFr.filter(s => s.trim()))} />
				</div>

				<EnglishVersion>
					<!-- Role (English) -->
					<div>
						<label for="roleEn" class="block text-sm font-medium text-foreground-alt mb-2">
							Rôle (anglais) {#if !englishAuto}<span class="text-red-700 dark:text-red-300">*</span>{/if}
						</label>
						<div class="relative">
							<Briefcase
								size={18}
								class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
							/>
							<input
								id="roleEn"
								name="roleEn"
								type="text"
								bind:value={roleEn}
								required={!englishAuto}
								placeholder="ex : Lead Vocalist & Songwriter"
								class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent"
							/>
						</div>
						<FieldRefusal send={save} name="roleEn" of="roleEn" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
					</div>

					<!-- Bio (English) -->
					<div>
						<label for="bioEn" class="block text-sm font-medium text-foreground-alt mb-2">
							Bio (anglais) {#if !englishAuto}<span class="text-red-700 dark:text-red-300">*</span>{/if}
						</label>
						<div class="relative">
							<FileText
								size={18}
								class="absolute left-3 top-3 text-muted-foreground"
							/>
							<textarea
								id="bioEn"
								name="bioEn"
								bind:value={bioEn}
								required={!englishAuto}
								rows="5"
								placeholder="Parlez-nous de ce talent (en anglais)..."
								class="w-full pl-10 pr-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-none"
							></textarea>
						</div>
						<FieldRefusal send={save} name="bioEn" of="bioEn" class="min-h-9 -mb-4 pt-1 text-xs leading-4" />
					</div>

					<!-- Quote (English) -->
					<div>
						<label for="quoteEn" class="block text-sm font-medium text-foreground-alt mb-2">
							Citation personnelle (anglais)
						</label>
						<textarea
							id="quoteEn"
							name="quoteEn"
							bind:value={quoteEn}
							rows="2"
							placeholder="Une citation ou une phrase accrocheuse (en anglais)..."
							class="w-full px-4 py-3 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent resize-none"
						></textarea>
					</div>

					<!-- Specializations (English) -->
					<div>
						<label class="block text-sm font-medium text-foreground-alt mb-2">
							Spécialisations (anglais)
						</label>
						<p class="text-xs text-muted-foreground mb-3">Ajoutez jusqu'à 5 spécialisations</p>

						<div class="space-y-2">
							{#each specializationsEn as spec, i}
								<div class="flex gap-2">
									<input
										type="text"
										bind:value={specializationsEn[i]}
										placeholder="ex : Spatial Audio Installation"
										class="flex-1 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
									/>
									<button
										type="button"
										onclick={() => specializationsEn = specializationsEn.filter((_, idx) => idx !== i)}
										class="px-3 py-2 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 rounded-lg transition-colors"
									>
										Supprimer
									</button>
								</div>
							{/each}

							{#if specializationsEn.length < 5}
								<button
									type="button"
									onclick={() => specializationsEn = [...specializationsEn, ""]}
									class="text-sm text-foreground-alt hover:text-foreground font-medium"
								>
									+ Ajouter une spécialisation
								</button>
							{/if}
						</div>

						<input type="hidden" name="specializationsEn" value={JSON.stringify(specializationsEn.filter(s => s.trim()))} />
					</div>
				</EnglishVersion>

				<!-- Social Links -->
				<div class="space-y-4">
					<h2 class="text-sm font-medium text-foreground-alt">Liens sociaux</h2>

					<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
						<div>
							<label for="instagram" class="block text-sm font-medium text-foreground-alt mb-2">
								Instagram
							</label>
							<div class="relative">
								<LinkIcon
									size={18}
									class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
								/>
								<input
									id="instagram"
									name="instagram"
									type="text" inputmode="url"
									bind:value={instagram}
									placeholder="https://instagram.com/username"
									class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
								/>
							</div>
							<FieldRefusal send={save} name="instagram" of="instagram" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
						</div>

						<div>
							<label for="linkedin" class="block text-sm font-medium text-foreground-alt mb-2">
								LinkedIn
							</label>
							<div class="relative">
								<LinkIcon
									size={18}
									class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
								/>
								<input
									id="linkedin"
									name="linkedin"
									type="text" inputmode="url"
									bind:value={linkedin}
									placeholder="https://linkedin.com/in/username"
									class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
								/>
							</div>
							<FieldRefusal send={save} name="linkedin" of="linkedin" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
						</div>

						<div>
							<label for="twitter" class="block text-sm font-medium text-foreground-alt mb-2">
								Twitter
							</label>
							<div class="relative">
								<LinkIcon
									size={18}
									class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
								/>
								<input
									id="twitter"
									name="twitter"
									type="text" inputmode="url"
									bind:value={twitter}
									placeholder="https://twitter.com/username"
									class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
								/>
							</div>
							<FieldRefusal send={save} name="twitter" of="twitter" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
						</div>

						<div>
							<label for="website" class="block text-sm font-medium text-foreground-alt mb-2">
								Site web
							</label>
							<div class="relative">
								<LinkIcon
									size={18}
									class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
								/>
								<input
									id="website"
									name="website"
									type="text" inputmode="url"
									bind:value={website}
									placeholder="https://example.com"
									class="w-full pl-10 pr-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm"
								/>
							</div>
							<FieldRefusal send={save} name="website" of="website" class="min-h-9 -mb-3 pt-1 text-xs leading-4" />
						</div>
					</div>
				</div>

				<!-- Publié Status -->
				<div class="flex items-center gap-3 p-4 bg-muted rounded-lg">
					<input
						id="published"
						name="published"
						type="checkbox"
						bind:checked={published}
						value="true"
						class="w-5 h-5 text-foreground border-border-input rounded focus:ring-foreground"
					/>
					<div>
						<label for="published" class="block text-sm font-medium text-foreground cursor-pointer">
							Publié
						</label>
						<p class="text-xs text-muted-foreground">
							Décochez pour sauvegarder comme brouillon
						</p>
					</div>
				</div>

				<!-- Submit Buttons: on a phone, the save stays at the bottom of the screen. -->
				<div class="contents lg:flex lg:flex-wrap lg:gap-x-3 lg:gap-y-2 lg:pt-4 lg:border-t lg:border-border-card">
					<div {@attach raisesToasts} class="max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:-mx-6 max-lg:border-t max-lg:border-border-card max-lg:bg-background max-lg:px-6 max-lg:py-3 lg:contents">
						<SendButton
							busy={save.busy || mediaSending.busy}
							doing={mediaSending.busy ? mediaSending.doing : 'Enregistrement…'}
							class="w-full lg:w-auto lg:flex-1 px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
						>
							Mettre à jour le talent
						</SendButton>
						<!-- On a phone, over the form: under a button that stays at the bottom of the screen, there is no room. -->
						<SendProblem
							problem={save.problem}
							place="max-lg:absolute max-lg:inset-x-0 max-lg:bottom-full lg:order-last lg:-mb-4 lg:min-h-10 lg:basis-full {save.problem
								? 'max-lg:border-t max-lg:border-border-card max-lg:bg-background max-lg:px-6 max-lg:py-2'
								: ''}"
						/>
					</div>
					<a
						href="/admin/talents"
						class="block lg:flex-1 px-6 py-3 bg-background border border-border-input text-foreground-alt rounded-lg hover:bg-muted focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium text-center"
					>
						Annuler
					</a>
				</div>
			</form>
		</div>
	</div>

<LeaveDialog {guard} />
