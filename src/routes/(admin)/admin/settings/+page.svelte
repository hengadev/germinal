<script lang="ts">
    import { enhance } from '$app/forms';
    import { Upload, Trash2, Image, Video, Mail, AlertTriangle, Gift } from '@lucide/svelte';
    import { getToastContext } from '$lib/components/toast/state.svelte';
    import type { PageData } from './$types';
    import type { SubmitFunction } from '@sveltejs/kit';

    let { data }: { data: PageData } = $props();

    const toast = getToastContext();

    let heroImageFile = $state<File | null>(null);
    let heroVideoFile = $state<File | null>(null);
    let heroImageInput: HTMLInputElement;
    let heroVideoInput: HTMLInputElement;

    function makeEnhance(label: string) {
        return ({ formData }: { formData: FormData }) =>
            async ({ result, update }: { result: import('@sveltejs/kit').ActionResult; update: () => Promise<void> }) => {
                if (result.type === 'success') {
                    toast.success('Succès', `${label} mis à jour`);
                    heroImageFile = null;
                    heroVideoFile = null;
                    await update();
                } else if (result.type === 'failure') {
                    const err = (result.data as { error?: string })?.error ?? 'Une erreur est survenue';
                    toast.error('Erreur', err);
                }
            };
    }

    // use:enhance takes the submit function, which returns the callback
    // that receives the result (it was handed the callback itself, so
    // `result` was undefined and the delete buttons threw).
    function makeClearEnhance(label: string): SubmitFunction {
        return () => async ({ result, update }) => {
            if (result.type === 'success') {
                toast.success('Supprimé', `${label} supprimé`);
                await update();
            } else if (result.type === 'failure') {
                const err = (result.data as { error?: string })?.error ?? 'Une erreur est survenue';
                toast.error('Erreur', err);
            }
        };
    }

    const settings = $derived(data.settings);
    const hasBoth = $derived(!!(settings?.heroImageId && settings?.heroVideoId));
    const maintenanceForcedByEnv = $derived(data.maintenanceForcedByEnv);

    let senderEmail = $state(settings?.senderEmail ?? '');
    let maintenanceMode = $state(settings?.maintenanceMode ?? false);
    let maintenanceForm: HTMLFormElement;
    let giftCardsEnabled = $state(settings?.giftCardsEnabled ?? false);
    let giftCardsForm: HTMLFormElement;

    function handleSenderEmailResult() {
        return async ({ result, update }: { result: import('@sveltejs/kit').ActionResult; update: (opts?: { reset?: boolean }) => Promise<void> }) => {
            if (result.type === 'success') {
                toast.success('Succès', 'Adresse expéditeur mise à jour');
                // No form reset: it would put the field back to its page-load value
                // without telling the bound state, so screen and state disagree.
                await update({ reset: false });
            } else if (result.type === 'failure') {
                const err = (result.data as { error?: string })?.error ?? 'Une erreur est survenue';
                toast.error('Erreur', err);
            }
        };
    }

    function handleGiftCardsResult() {
        return async ({ result, update }: { result: import('@sveltejs/kit').ActionResult; update: (opts?: { reset?: boolean }) => Promise<void> }) => {
            if (result.type === 'success') {
                toast.success('Succès', giftCardsEnabled ? 'Cartes cadeaux en vente' : 'Cartes cadeaux fermées');
                await update({ reset: false });
            } else if (result.type === 'failure') {
                giftCardsEnabled = !giftCardsEnabled; // revert optimistic toggle
                const err = (result.data as { error?: string })?.error ?? 'Une erreur est survenue';
                toast.error('Erreur', err);
            }
        };
    }

    function handleMaintenanceResult() {
        return async ({ result, update }: { result: import('@sveltejs/kit').ActionResult; update: (opts?: { reset?: boolean }) => Promise<void> }) => {
            if (result.type === 'success') {
                toast.success('Succès', maintenanceMode ? 'Mode maintenance activé' : 'Mode maintenance désactivé');
                // No form reset: it would put the field back to its page-load value
                // without telling the bound state, so screen and state disagree.
                await update({ reset: false });
            } else if (result.type === 'failure') {
                maintenanceMode = !maintenanceMode; // revert optimistic toggle
                const err = (result.data as { error?: string })?.error ?? 'Une erreur est survenue';
                toast.error('Erreur', err);
            }
        };
    }
</script>

<svelte:head>
    <title>Paramètres | Tableau de bord Admin</title>
</svelte:head>

<div class="min-h-screen bg-muted">
    <main class="container mx-auto px-4 py-12">
        <div class="max-w-2xl mx-auto grid gap-8">
            <div>
                <h1 class="text-2xl font-bold">Paramètres du Site</h1>
                <p class="text-muted-foreground mt-1 text-sm">Configurez les médias de la page d'accueil, l'adresse expéditeur des emails, les cartes cadeaux et le mode maintenance.</p>
            </div>

            {#if hasBoth}
                <div class="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg px-4 py-3">
                    <p class="text-sm text-amber-800 dark:text-amber-300">La vidéo est prioritaire sur l'image lorsque les deux sont définies.</p>
                </div>
            {/if}

            <!-- Hero Image -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Image size={20} class="text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Image Hero</h2>
                        <p class="text-xs text-muted-foreground">Accepte: JPEG, PNG, WebP, GIF</p>
                    </div>
                </div>

                {#if settings?.heroImage}
                    <div class="relative">
                        <img
                            src={settings.heroImage.url}
                            alt="Hero actuel"
                            class="w-full max-h-48 object-cover rounded-md border border-border-card"
                        />
                        <p class="text-xs text-muted-foreground mt-1">
                            {(settings.heroImage.size / 1024).toFixed(0)} Ko · {settings.heroImage.mimeType}
                        </p>
                    </div>

                    <form
                        method="POST"
                        action="?/clearHeroImage"
                        use:enhance={makeClearEnhance('Image hero')}
                    >
                        <button
                            type="submit"
                            class="flex items-center gap-2 px-4 py-2 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors"
                        >
                            <Trash2 size={16} />
                            Supprimer l'image hero
                        </button>
                    </form>
                {:else}
                    <p class="text-sm text-muted-foreground">Aucune image hero définie — l'image statique par défaut est utilisée.</p>
                {/if}

                <form
                    method="POST"
                    action="?/uploadHeroImage"
                    enctype="multipart/form-data"
                    use:enhance={makeEnhance('Image hero')}
                    class="grid gap-3"
                >
                    <input
                        bind:this={heroImageInput}
                        type="file"
                        name="file"
                        accept="image/*"
                        class="hidden"
                        onchange={(e) => {
                            const f = (e.target as HTMLInputElement).files?.[0];
                            heroImageFile = f ?? null;
                        }}
                    />
                    <div class="flex items-center gap-3">
                        <button
                            type="button"
                            onclick={() => heroImageInput.click()}
                            class="flex items-center gap-2 px-4 py-2 text-sm border border-border-card rounded-lg hover:bg-muted transition-colors"
                        >
                            <Upload size={16} />
                            {heroImageFile ? heroImageFile.name : 'Choisir un fichier'}
                        </button>
                        {#if heroImageFile}
                            <button
                                type="submit"
                                class="flex items-center gap-2 px-4 py-2 text-sm bg-foreground text-background rounded-lg hover:opacity-80 transition-opacity"
                            >
                                Enregistrer
                            </button>
                        {/if}
                    </div>
                </form>
            </div>

            <!-- Hero Video -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Video size={20} class="text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Vidéo Hero</h2>
                        <p class="text-xs text-muted-foreground">Accepte: MP4, WebM, QuickTime · Lecture automatique, muet, en boucle</p>
                    </div>
                </div>

                {#if settings?.heroVideo}
                    <div>
                        <video
                            src={settings.heroVideo.url}
                            class="w-full max-h-48 object-cover rounded-md border border-border-card"
                            autoplay
                            muted
                            loop
                            playsinline
                        ></video>
                        <p class="text-xs text-muted-foreground mt-1">
                            {(settings.heroVideo.size / 1024 / 1024).toFixed(1)} Mo · {settings.heroVideo.mimeType}
                        </p>
                    </div>

                    <form
                        method="POST"
                        action="?/clearHeroVideo"
                        use:enhance={makeClearEnhance('Vidéo hero')}
                    >
                        <button
                            type="submit"
                            class="flex items-center gap-2 px-4 py-2 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors"
                        >
                            <Trash2 size={16} />
                            Supprimer la vidéo hero
                        </button>
                    </form>
                {:else}
                    <p class="text-sm text-muted-foreground">Aucune vidéo hero définie.</p>
                {/if}

                <form
                    method="POST"
                    action="?/uploadHeroVideo"
                    enctype="multipart/form-data"
                    use:enhance={makeEnhance('Vidéo hero')}
                    class="grid gap-3"
                >
                    <input
                        bind:this={heroVideoInput}
                        type="file"
                        name="file"
                        accept="video/*"
                        class="hidden"
                        onchange={(e) => {
                            const f = (e.target as HTMLInputElement).files?.[0];
                            heroVideoFile = f ?? null;
                        }}
                    />
                    <div class="flex items-center gap-3">
                        <button
                            type="button"
                            onclick={() => heroVideoInput.click()}
                            class="flex items-center gap-2 px-4 py-2 text-sm border border-border-card rounded-lg hover:bg-muted transition-colors"
                        >
                            <Upload size={16} />
                            {heroVideoFile ? heroVideoFile.name : 'Choisir un fichier'}
                        </button>
                        {#if heroVideoFile}
                            <button
                                type="submit"
                                class="flex items-center gap-2 px-4 py-2 text-sm bg-foreground text-background rounded-lg hover:opacity-80 transition-opacity"
                            >
                                Enregistrer
                            </button>
                        {/if}
                    </div>
                </form>
            </div>

            <!-- Sender / contact email -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Mail size={20} class="text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Adresse expéditeur</h2>
                        <p class="text-xs text-muted-foreground">Utilisée comme adresse d'envoi pour les emails aux invités (confirmations, rappels, liste d'attente)</p>
                    </div>
                </div>

                <form
                    method="POST"
                    action="?/updateSenderEmail"
                    use:enhance={handleSenderEmailResult}
                    class="grid gap-3"
                >
                    <label for="senderEmail" class="sr-only">Adresse expéditeur</label>
                    <input
                        id="senderEmail"
                        name="senderEmail"
                        type="email"
                        bind:value={senderEmail}
                        placeholder="ex: noreply@germinalstudio.co"
                        class="w-full px-4 py-2 text-sm border border-border-input rounded-lg bg-background focus:ring-foreground focus:outline-none focus:ring-2"
                    />
                    <div>
                        <button
                            type="submit"
                            class="flex items-center gap-2 px-4 py-2 text-sm bg-foreground text-background rounded-lg hover:opacity-80 transition-opacity"
                        >
                            Enregistrer
                        </button>
                    </div>
                </form>
            </div>

            <!-- Gift cards -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Gift size={20} class="text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Cartes cadeaux</h2>
                        <p class="text-xs text-muted-foreground">Ouvre la vente des cartes cadeaux sur le site, avec son lien en pied de page. Les cartes déjà vendues restent utilisables dans tous les cas.</p>
                    </div>
                </div>

                <form
                    bind:this={giftCardsForm}
                    method="POST"
                    action="?/toggleGiftCards"
                    use:enhance={handleGiftCardsResult}
                >
                    <input type="hidden" name="giftCardsEnabled" value={giftCardsEnabled ? 'true' : 'false'} />
                    <div class="flex items-center gap-3 p-4 bg-muted rounded-lg">
                        <input
                            id="giftCardsEnabled"
                            type="checkbox"
                            bind:checked={giftCardsEnabled}
                            class="w-5 h-5 text-foreground border-border-input rounded focus:ring-foreground"
                            onchange={() => giftCardsForm.requestSubmit()}
                        />
                        <div>
                            <label for="giftCardsEnabled" class="block text-sm font-medium text-foreground cursor-pointer">Vendre des cartes cadeaux</label>
                            <p class="text-xs text-muted-foreground">
                                {#if giftCardsEnabled}
                                    En vente — la page « Carte cadeau » est ouverte
                                {:else}
                                    Fermée — la page « Carte cadeau » n’est ni accessible ni liée
                                {/if}
                            </p>
                        </div>
                    </div>
                </form>
            </div>

            <!-- Maintenance mode -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <AlertTriangle size={20} class="text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Mode maintenance</h2>
                        <p class="text-xs text-muted-foreground">Affiche une page de maintenance aux visiteurs et bloque les nouvelles réservations. L'accès admin reste disponible.</p>
                    </div>
                </div>

                <form
                    bind:this={maintenanceForm}
                    method="POST"
                    action="?/toggleMaintenanceMode"
                    use:enhance={handleMaintenanceResult}
                >
                    <input type="hidden" name="maintenanceMode" value={maintenanceMode ? 'true' : 'false'} />
                    <div class="flex items-center gap-3 p-4 bg-muted rounded-lg" class:opacity-60={maintenanceForcedByEnv}>
                        <input
                            id="maintenanceMode"
                            type="checkbox"
                            bind:checked={maintenanceMode}
                            disabled={maintenanceForcedByEnv}
                            class="w-5 h-5 text-foreground border-border-input rounded focus:ring-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            onchange={() => maintenanceForm.requestSubmit()}
                        />
                        <div>
                            <label for="maintenanceMode" class="block text-sm font-medium text-foreground" class:cursor-not-allowed={maintenanceForcedByEnv} class:cursor-pointer={!maintenanceForcedByEnv}>Activer le mode maintenance</label>
                            <p class="text-xs text-muted-foreground">
                                {#if maintenanceForcedByEnv}
                                    Forcé par l’environnement (MAINTENANCE_MODE=true) — le site est en maintenance tant que cette variable n’est pas retirée ou mise à false. Ce réglage est sans effet.
                                {:else if maintenanceMode}
                                    Activé — le site est actuellement en maintenance
                                {:else}
                                    Désactivé — le site est accessible normalement
                                {/if}
                            </p>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    </main>
</div>
