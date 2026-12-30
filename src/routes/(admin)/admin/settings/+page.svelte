<script lang="ts">
    import { enhance } from '$app/forms';
    import { Image, Video, Mail, AlertTriangle, ChevronRight, CreditCard, Gift, Loader2 } from '@lucide/svelte';
    import { tick } from 'svelte';
    import { getToastContext } from '#lib/components/toast/state.svelte.ts';
    import RowAction from '#lib/components/admin/RowAction.svelte';
    import Question from '#lib/components/admin/Question.svelte';
    import FieldRefusal from '#lib/components/admin/FieldRefusal.svelte';
    import SendButton from '#lib/components/admin/SendButton.svelte';
    import SendProblem from '#lib/components/admin/SendProblem.svelte';
    import LeaveDialog from '#lib/components/admin/LeaveDialog.svelte';
    import MediaUpload from '#lib/components/MediaUpload.svelte';
    import { sending } from '#lib/utils/sending.svelte.ts';
    import { guardForm } from '#lib/utils/leave-guard.svelte.ts';
    import { mediaSending } from '#lib/utils/media-sending.svelte.ts';
    import type { Media } from '#lib/types/media.ts';
    import type { PageData } from './$types';

    let { data }: { data: PageData } = $props();

    /** Two pages that are not in the menu. */
    const FOLLOW_UP = [
        { href: '/admin/emails', label: 'Emails envoyés', text: 'Chaque email de l’application, ce qu’il est devenu et ce qu’il dit.', icon: Mail },
        { href: '/admin/webhooks', label: 'Journal technique des paiements', text: 'Les paiements pour lesquels Stripe n’a pas encore répondu.', icon: CreditCard }
    ];

    const toast = getToastContext();

    const settings = $derived(data.settings);
    const spotlightTitle = $derived(data.spotlightTitle);
    const maintenanceForcedByEnv = $derived(data.maintenanceForcedByEnv);

    // What is saved. Each control starts from it, and comes back to it after every answer,
    // and when there is none.
    const savedSender = $derived(settings?.senderEmail ?? '');
    const savedClosed = $derived(maintenanceForcedByEnv || settings?.maintenanceMode === true);
    const savedSales = $derived(settings?.giftCardsEnabled === true);
    let senderEmail = $derived(savedSender);
    let maintenanceMode = $derived(savedClosed);
    let giftCardsEnabled = $derived(savedSales);
    let maintenanceForm: HTMLFormElement;
    let giftCardsForm: HTMLFormElement;
    let question = $state<Question>();

    /** The home page's photo or video: the field sends the file, this form keeps it. */
    function hero(one: {
        name: 'heroImage' | 'heroVideo';
        noun: 'photo' | 'vidéo';
        saved: () => Media | null | undefined;
    }) {
        let shown = $derived.by(() => {
            const media = one.saved();
            return media ? [media] : [];
        });
        let arrived = $state('');
        let sent = '';
        let form: HTMLFormElement;

        const keep = sending({
            says: 'button',
            reset: false,
            before: ({ formData }) => {
                sent = String(formData.get('mediaId'));
            },
            done: () => toast.success('Succès', `${one.noun === 'photo' ? 'Photo' : 'Vidéo'} d’accueil mise à jour`),
            after: () => (arrived = arrived === sent ? '' : arrived),
            // One that arrived while the former was being kept.
            settled: () => {
                if (arrived && arrived !== sent) form.requestSubmit();
            }
        });

        return {
            keep,
            get shown() {
                return shown;
            },
            get arrived() {
                return arrived;
            },
            attach: (node: HTMLFormElement) => void (form = node),
            async arrive([media]: Media[]) {
                arrived = media.id;
                await tick();
                form.requestSubmit();
            },
            /** Removing is asked first; a file that could not be kept only leaves the field. */
            async remove(mediaId: string, pressed: HTMLElement) {
                if (mediaId !== one.saved()?.id) {
                    arrived = '';
                    keep.clear();
                    shown = [...shown];
                    return false;
                }
                const name = `${one.noun} d’accueil`;
                question?.ask(
                    {
                        title: `Supprimer la ${name} ?`,
                        text: 'La page d’accueil ne l’affichera plus. Cette action est définitive.',
                        confirm: `Supprimer la ${one.noun}`,
                        doing: 'Suppression…',
                        action: one.name === 'heroImage' ? '?/clearHeroImage' : '?/clearHeroVideo',
                        saved: `${one.noun === 'photo' ? 'Photo' : 'Vidéo'} d’accueil supprimée`
                    },
                    pressed
                );
                return false;
            }
        };
    }

    const image = hero({ name: 'heroImage', noun: 'photo', saved: () => data.settings?.heroImage });
    const video = hero({ name: 'heroVideo', noun: 'vidéo', saved: () => data.settings?.heroVideo });

    /** Why visitors do not see what is saved. */
    const hidden = $derived(spotlightTitle ? `Pas affichée en ce moment : ${spotlightTitle} est à la une.` : '');
    const imageUnseen = $derived(
        settings?.heroImage
            ? hidden || (settings.heroVideo ? 'Pas affichée : la vidéo la remplace.' : '')
            : hidden || settings?.heroVideo ? '' : 'Les visiteurs voient la photo du dernier projet.'
    );
    const videoUnseen = $derived(settings?.heroVideo ? hidden : '');

    // Left while it travels, or before it is kept, the file would be lost.
    const guard = guardForm(
        () => mediaSending.busy || [image, video].some(({ keep }) => keep.busy || keep.problem !== null)
    );

    // No form reset below: it would put the field back to its page-load value
    // without telling the bound state, so screen and state disagree.
    const sender = sending({
        // It sends an email: without an answer, one may have left.
        says: 'once',
        reset: false,
        done: ({ success }) => toast.success('Succès', success)
    });

    /** The switch whose last change was not saved: said beside it. */
    let notSaved = $state<'maintenance' | 'giftCards' | null>(null);

    /** A switch moves at once, and shows what is saved as soon as its answer is there. */
    const switching = (name: 'maintenance' | 'giftCards', told: () => string, back: () => void) =>
        sending({
            says: 'button',
            toast,
            reset: false,
            before: ({ formData }) => {
                notSaved = null;
                // The hidden field may not have been drawn again yet.
                if (name === 'giftCards') formData.set('giftCardsEnabled', String(giftCardsEnabled));
            },
            done: () => toast.success('Succès', told()),
            // Back with the sentence that says why, and after a success with what was read again.
            failed: () => {
                notSaved = name;
                back();
            },
            settled: back
        });

    const giftCards = switching(
        'giftCards',
        () => (giftCardsEnabled ? 'Cartes cadeaux en vente' : 'Cartes cadeaux fermées'),
        () => (giftCardsEnabled = savedSales)
    );
    const maintenance = switching(
        'maintenance',
        () => 'Mode maintenance désactivé',
        () => (maintenanceMode = savedClosed)
    );

    /** Closing is asked first; reopening is not. */
    function changeMaintenance(event: Event & { currentTarget: HTMLInputElement }) {
        if (!maintenanceMode) return maintenanceForm.requestSubmit();
        maintenanceMode = false;
        notSaved = null;
        question?.ask(
            {
                title: 'Fermer le site au public ?',
                text: 'Plus aucune réservation ne sera possible. Les billets déjà envoyés s’ouvrent toujours.',
                confirm: 'Fermer le site',
                doing: 'Fermeture…',
                action: '?/toggleMaintenanceMode',
                fields: { maintenanceMode: 'true' },
                saved: 'Mode maintenance activé',
                failed: () => (notSaved = 'maintenance')
            },
            event.currentTarget
        );
    }
</script>

{#snippet keeping(one: typeof image, action: string, unseen: string)}
    <form method="POST" {action} use:enhance={one.keep.enhance} {@attach one.attach}>
        <input type="hidden" name="mediaId" value={one.arrived} />
        <p class="min-h-10 sm:min-h-5 text-sm text-foreground-alt">{unseen}</p>
        <SendProblem problem={one.keep.problem} place="" />
        {#if one.keep.problem}
            <button type="submit" class="mt-2 px-4 py-2 min-h-11 text-sm border border-border-card rounded-lg hover:bg-muted transition-colors">
                Réessayer
            </button>
        {/if}
    </form>
{/snippet}

{#snippet saving()}
    <span>
        <Loader2 size={16} class="animate-spin" aria-hidden="true" />
        <span class="sr-only">Enregistrement…</span>
    </span>
{/snippet}

<svelte:head>
    <title>Paramètres | Tableau de bord Admin</title>
</svelte:head>

<div class="min-h-screen bg-muted">
    <div class="container mx-auto px-4 py-12">
        <div class="max-w-2xl mx-auto grid gap-8">
            <div>
                <h1 class="text-2xl font-bold">Paramètres du Site</h1>
                <p class="text-muted-foreground mt-1 text-sm">Configurez les médias de la page d'accueil, l'adresse expéditeur des emails, les cartes cadeaux et le mode maintenance.</p>
            </div>

            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Image size={20} class="shrink-0 text-muted-foreground" />
                    <h2 class="font-semibold">Photo d’accueil</h2>
                </div>

                <MediaUpload
                    mode="single"
                    entityType="site"
                    role="hero_image"
                    existingMedia={image.shown}
                    onUpload={image.arrive}
                    onRemove={() => {}}
                    onBeforeRemove={image.remove}
                />
                {@render keeping(image, '?/keepHeroImage', imageUnseen)}
            </div>

            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Video size={20} class="shrink-0 text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Vidéo d’accueil</h2>
                        <p class="text-xs text-muted-foreground">Lecture automatique, muet, en boucle. Une quinzaine de secondes suffit.</p>
                    </div>
                </div>

                <MediaUpload
                    mode="single"
                    accept="video/*"
                    entityType="site"
                    role="hero_video"
                    existingMedia={video.shown}
                    onUpload={video.arrive}
                    onRemove={() => {}}
                    onBeforeRemove={video.remove}
                />
                {@render keeping(video, '?/keepHeroVideo', videoUnseen)}
            </div>

            <!-- Sender / contact email -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Mail size={20} class="shrink-0 text-muted-foreground" />
                    <div class="min-w-0">
                        <h2 class="font-semibold">Adresse expéditeur</h2>
                        <p class="text-xs text-muted-foreground">Utilisée comme adresse d'envoi pour les emails aux clients (confirmations, rappels, liste d'attente)</p>
                        <p class="mt-1 text-xs text-foreground-alt break-words">Les réponses arrivent à {data.contactEmail}</p>
                    </div>
                </div>

                <div class="grid gap-3">
                    <form id="sender" method="POST" action="?/updateSenderEmail" novalidate use:enhance={sender.enhance}>
                        <label for="senderEmail" class="sr-only">Adresse expéditeur</label>
                        <input
                            id="senderEmail"
                            name="senderEmail"
                            type="email"
                            bind:value={senderEmail}
                            placeholder="ex: noreply@germinalstudio.co"
                            aria-describedby="senderEmail-refusal"
                            class="w-full px-4 py-2 text-sm border border-border-input rounded-lg bg-background focus:ring-foreground focus:outline-none focus:ring-2"
                        />
                        <FieldRefusal send={sender} name="senderEmail" of="senderEmail" class="min-h-13 min-[360px]:min-h-9 pt-1 text-xs leading-4 text-foreground-alt break-words">
                            Adresse utilisée : {savedSender || data.defaultSender}{savedSender ? '' : ' (par défaut)'}
                        </FieldRefusal>
                    </form>

                    <!-- Out of its form: the way back is a form too, and stands beside it. -->
                    <div class="grid justify-items-start gap-x-3 sm:grid-cols-[auto_1fr]">
                        <SendButton
                            form="sender"
                            busy={sender.busy}
                            doing="Enregistrement…"
                            class="flex items-center gap-2 min-h-11 px-4 py-2 text-sm bg-foreground text-background rounded-lg hover:opacity-80 transition-opacity"
                        >
                            Enregistrer
                        </SendButton>
                        <SendProblem problem={sender.problem} place="mt-2 min-h-15 sm:col-span-2 sm:-mb-4 sm:min-h-10" />
                        <!-- Its place is kept, at the end of the card on a phone: it comes once another address is saved. -->
                        <div class="min-h-11 sm:col-start-2 sm:row-start-1">
                            {#if savedSender}
                                <RowAction
                                    action="?/resetSenderEmail"
                                    doing="Enregistrement…"
                                    saved="Adresse par défaut rétablie."
                                    class="flex items-center gap-2 min-h-11 px-4 py-2 text-sm border border-border-card rounded-lg hover:bg-muted transition-colors"
                                >
                                    Revenir à l’adresse par défaut
                                </RowAction>
                            {/if}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Gift cards -->
            <div class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <Gift size={20} class="shrink-0 text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Cartes cadeaux</h2>
                        <p class="text-xs text-muted-foreground">Ouvre la vente des cartes cadeaux sur le site, avec son lien en pied de page. Les cartes déjà vendues restent utilisables dans tous les cas.</p>
                    </div>
                </div>

                <form
                    bind:this={giftCardsForm}
                    method="POST"
                    action="?/toggleGiftCards"
                    use:enhance={giftCards.enhance}
                >
                    <input type="hidden" name="giftCardsEnabled" value={giftCardsEnabled ? 'true' : 'false'} />
                    <div class="flex items-center gap-3 p-4 bg-muted rounded-lg">
                        <span class="grid shrink-0 place-items-center *:[grid-area:1/1]">
                            <input
                                id="giftCardsEnabled"
                                type="checkbox"
                                bind:checked={giftCardsEnabled}
                                class="w-5 h-5 text-foreground border-border-input rounded focus:ring-foreground {giftCards.busy ? 'invisible' : ''}"
                                disabled={giftCards.busy}
                                onchange={() => giftCardsForm.requestSubmit()}
                            />
                            {#if giftCards.busy}{@render saving()}{/if}
                        </span>
                        <div>
                            <label for="giftCardsEnabled" class="block text-sm font-medium text-foreground cursor-pointer">Vendre des cartes cadeaux</label>
                            <p class="min-h-8 text-xs text-muted-foreground" aria-live="polite">
                                {#if notSaved === 'giftCards'}
                                    <span class="text-red-700 dark:text-red-300">Non enregistré : la vente est toujours {savedSales ? 'ouverte' : 'fermée'}.</span>
                                {:else if giftCardsEnabled}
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
            <div id="maintenance" class="bg-background rounded-lg border border-border-card p-6 grid gap-5">
                <div class="flex items-center gap-3">
                    <AlertTriangle size={20} class="shrink-0 text-muted-foreground" />
                    <div>
                        <h2 class="font-semibold">Mode maintenance</h2>
                        <p class="text-xs text-muted-foreground">Affiche une page de maintenance aux visiteurs et bloque les nouvelles réservations. L'accès admin reste disponible.</p>
                    </div>
                </div>

                <form
                    bind:this={maintenanceForm}
                    method="POST"
                    action="?/toggleMaintenanceMode"
                    use:enhance={maintenance.enhance}
                >
                    <!-- Sent to reopen only: closing is sent by the window that asks. -->
                    <input type="hidden" name="maintenanceMode" value="false" />
                    <div class="flex items-center gap-3 p-4 bg-muted rounded-lg" class:opacity-60={maintenanceForcedByEnv}>
                        <span class="grid shrink-0 place-items-center *:[grid-area:1/1]">
                            <input
                                id="maintenanceMode"
                                type="checkbox"
                                bind:checked={maintenanceMode}
                                disabled={maintenanceForcedByEnv || maintenance.busy}
                                class="w-5 h-5 text-foreground border-border-input rounded focus:ring-foreground disabled:cursor-not-allowed disabled:opacity-50 {maintenance.busy ? 'invisible' : ''}"
                                data-asks="close-site"
                                onchange={changeMaintenance}
                            />
                            {#if maintenance.busy}{@render saving()}{/if}
                        </span>
                        <div>
                            <label for="maintenanceMode" class="block text-sm font-medium text-foreground" class:cursor-not-allowed={maintenanceForcedByEnv} class:cursor-pointer={!maintenanceForcedByEnv}>Activer le mode maintenance</label>
                            <p class="min-h-8 text-xs text-muted-foreground" aria-live="polite">
                                {#if maintenanceForcedByEnv}
                                    Les réglages du serveur gardent le site fermé : il ne peut pas être rouvert depuis cette page. Demandez à la personne qui s’occupe du serveur.
                                {:else if notSaved === 'maintenance'}
                                    <span class="text-red-700 dark:text-red-300">Non enregistré : le site est toujours {savedClosed ? 'fermé' : 'ouvert'}.</span>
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

            <section aria-labelledby="follow-up" class="bg-background rounded-lg border border-border-card p-6">
                <h2 id="follow-up" class="font-semibold">Suivi technique</h2>
                <ul class="mt-2 divide-y divide-border-card">
                    {#each FOLLOW_UP as { href, label, text, icon: Icon } (href)}
                        <li>
                            <a {href} class="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-muted">
                                <Icon size={20} class="shrink-0 text-foreground-alt" aria-hidden="true" />
                                <span class="min-w-0 flex-1">
                                    <span class="block text-sm font-medium text-foreground">{label}</span>
                                    <span class="block text-xs text-foreground-alt">{text}</span>
                                </span>
                                <ChevronRight size={16} class="shrink-0 text-foreground-alt" aria-hidden="true" />
                            </a>
                        </li>
                    {/each}
                </ul>
            </section>
        </div>
    </div>
</div>

<Question bind:this={question} />

<LeaveDialog {guard} />
