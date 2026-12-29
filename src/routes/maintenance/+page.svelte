<script lang="ts">
    import Logo from '#lib/components/Logo.svelte';
    import type { PageData } from './$types';

    let { data }: { data: PageData } = $props();

    // Both languages here: the page runs no script, and the texts of the site are loaded for
    // the server's one language.
    const TEXTS = {
        fr: {
            coming: 'Une expérience se prépare',
            seasons: ['Hiver', 'Printemps', 'Été', 'Automne'],
            booked: 'Vous avez une réservation ? Votre billet s’ouvre toujours.',
            question: 'Une question :'
        },
        en: {
            coming: 'An experience is being prepared',
            seasons: ['Winter', 'Spring', 'Summer', 'Autumn'],
            booked: 'Already booked? Your ticket still opens.',
            question: 'Any questions:'
        }
    };

    // The upcoming season, so the teaser never shows a season that has already passed.
    // Meteorological seasons: Winter starts in December, Spring in March, Summer in June, Autumn in September.
    // A season is labelled with the year it starts in (Winter starting December 2026 = "Winter 2026").
    function nextSeason(seasons: string[], now: Date): string {
        const month = now.getMonth(); // 0-11
        const current = Math.floor(((month + 1) % 12) / 3); // Dec-Feb → 0, Mar-May → 1, …
        const next = (current + 1) % 4;
        const startMonth = [11, 2, 5, 8][next];
        const year = startMonth < month ? now.getFullYear() + 1 : now.getFullYear();
        return `${seasons[next]} ${year}`;
    }

    const texts = $derived(TEXTS[data.lang]);
    const season = $derived(nextSeason(texts.seasons, new Date()));
</script>

<svelte:head>
    <title>Germinal</title>
    <meta name="robots" content="noindex" />
</svelte:head>

<div class="min-h-screen bg-foreground flex items-center justify-center px-4">
    <div class="text-center text-background">
        <h1 class="mb-6"><Logo class="block h-12 md:h-16 w-auto mx-auto" /></h1>
        <p class="text-background/60 text-sm tracking-widest uppercase">{texts.coming} &mdash; {season}</p>
        <p class="mt-6 mx-auto max-w-sm text-background/60 text-sm leading-relaxed">
            {texts.booked}<br />
            {texts.question} <a href="mailto:{data.contactEmail}" class="inline-block py-3 text-background underline underline-offset-4">{data.contactEmail}</a>
        </p>
    </div>
</div>
