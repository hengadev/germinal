<script lang="ts">
    // A Talent's page (issue 093, board F2): a white page under a photograph.
    // The hero and the « Talent suivant » band take the portrait (or the
    // initials on grey), the top bar lies over the hero (see Navigation), the
    // biography and its facts, « Avec Germinal » (the projects), the other
    // photographs in the full-screen viewer, and the invitation to write.
    import { t, locale } from 'svelte-i18n';
    import type { PageData } from './$types';
    import { page } from '$app/state';
    import Portrait from '#lib/components/Portrait.svelte';
    import PhotoViewer from '#lib/components/PhotoViewer.svelte';
    import { quoted } from '#lib/components/home/home.ts';
    import { mediaAlt } from '#lib/utils/media-alt.ts';
    import { firstSentence, localizedText } from '#lib/utils/event-text.ts';
    import { safeSocialLinks } from '#lib/utils/social-links.ts';
    import { pageLang, paragraphsOf, type PageMedium } from '#lib/utils/event-page.ts';
    import { bookingStateOf, dateBlockOf } from '#lib/utils/programme.ts';
    import { creditLine, type CreditWords } from '#lib/utils/talent-credits.ts';
    import { formatSeatingDate } from '#lib/utils/event-time.ts';

    let { data }: { data: PageData } = $props();

    const label = 'text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground';
    const lang = $derived(pageLang($locale));
    const words: CreditWords = (id, options) => $t(id, options);

    const name = $derived(`${data.talent.firstName} ${data.talent.lastName}`);
    const role = $derived(localizedText(data.talent.roleEn, data.talent.roleFr, $locale));
    const quote = $derived(localizedText(data.talent.quoteEn, data.talent.quoteFr, $locale));
    const bio = $derived(localizedText(data.talent.bioEn, data.talent.bioFr, $locale));
    const trade = $derived(
        data.talent.category ? localizedText(data.talent.category.displayNameEn, data.talent.category.displayNameFr, $locale) : role
    );
    const portrait = $derived(data.talent.profileMedia?.type === 'image' ? data.talent.profileMedia.url : null);
    const heroLine = $derived([trade, data.talent.city].filter(Boolean).join(' · '));
    const paragraphs = $derived(paragraphsOf(bio));

    const place = $derived([data.talent.city, data.talent.country].filter(Boolean).join(', '));
    const specialities = $derived.by(() => {
        try {
            const list = JSON.parse(localizedText(data.talent.specializationsEn, data.talent.specializationsFr, $locale) || '[]');
            return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string' && s.trim() !== '') : [];
        } catch {
            return [];
        }
    });
    // Only absolute http(s) links are rendered, whatever is stored.
    const links = $derived.by(() => {
        const social = safeSocialLinks(data.talent.socialLinks);
        const out: { label: string; href: string }[] = [];
        if (social.instagram) out.push({ label: 'Instagram', href: social.instagram });
        if (social.website) out.push({ label: $t('talents.page.website'), href: social.website });
        if (social.linkedin) out.push({ label: 'LinkedIn', href: social.linkedin });
        return out;
    });
    const facts = $derived(
        [
            { label: $t('talents.page.trade'), value: role },
            { label: $t('talents.page.city'), value: place },
            { label: $t('talents.page.specialities'), value: specialities.join(', ') },
        ].filter((fact) => fact.value !== '')
    );

    const upcoming = $derived(data.credits.filter((c) => c.upcoming));
    const past = $derived(data.credits.filter((c) => !c.upcoming));
    const countsLine = $derived(
        [
            past.length > 0 ? $t('talents.projects', { values: { count: past.length } }) : '',
            upcoming.length > 0 ? $t('talents.page.upcomingCount', { values: { count: upcoming.length } }) : '',
        ]
            .filter(Boolean)
            .join(' · ')
    );
    /** « Septembre 2025 », with a capital first letter. */
    function monthOf(startDate: Date | string | null, timeZone: string): string {
        if (!startDate) return '';
        const month = formatSeatingDate(startDate, timeZone, lang, { month: 'long', year: 'numeric' });
        return month.charAt(0).toLocaleUpperCase(lang) + month.slice(1);
    }

    const photographs: PageMedium[] = $derived(
        (data.talent.media ?? []).filter((m) => m.id !== data.talent.profileMediaId && m.type !== 'video')
    );
    let openAt: number | null = $state(null);

    const nextName = $derived(data.next ? `${data.next.firstName} ${data.next.lastName}` : '');
    const nextRole = $derived(data.next ? localizedText(data.next.roleEn, data.next.roleFr, $locale) : '');

    const pageTitle = $derived(`${name} | Germinal`);
    const description = $derived(quote || firstSentence(bio).first);
    const ogImage = $derived(data.talent.profileMedia?.url);
</script>

<svelte:head>
    <title>{pageTitle}</title>
    <meta name="description" content={description} />

    <!-- Open Graph -->
    <meta property="og:type" content="profile" />
    <meta property="og:site_name" content="Germinal" />
    <meta property="og:title" content={pageTitle} />
    <meta property="og:description" content={description} />
    <meta property="og:url" content={page.url.href} />
    {#if ogImage}
        <meta property="og:image" content={ogImage} />
        <meta property="og:image:alt" content={name} />
    {/if}

    <!-- Twitter Card -->
    <meta name="twitter:card" content={ogImage ? 'summary_large_image' : 'summary'} />
    <meta name="twitter:title" content={pageTitle} />
    <meta name="twitter:description" content={description} />
    {#if ogImage}
        <meta name="twitter:image" content={ogImage} />
    {/if}
</svelte:head>

{#snippet creditRow(c: (typeof data.credits)[number])}
    {@const d = dateBlockOf(c, lang)}
    {@const title = localizedText(c.titleEn, c.titleFr, $locale)}
    <li class="border-t border-border-card">
        <a href="/events/{c.eventId}" class="group grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-5 py-[18px] lg:grid-cols-[280px_minmax(0,1fr)_180px] lg:gap-x-10 lg:py-6">
            <span class="flex flex-col">
                <span class="block font-serif text-[26px] leading-[0.95] whitespace-nowrap lg:text-[44px]">{d.days}</span>
                <span class="mt-2.5 block text-xs font-medium tracking-[0.15em] text-muted-foreground uppercase">{d.month}</span>
            </span>
            <span class="min-w-0">
                <span class="block font-serif text-[28px] leading-[1.05] lg:text-[44px]">{title}</span>
                <span class="mt-1.5 block text-foreground-alt">{creditLine(localizedText(c.roleEn, c.role, $locale), c.others, words)}</span>
                {#if c.booking}
                    {@const state = bookingStateOf(c.booking, c, lang, $t)}
                    <span class="mt-2.5 block font-mono text-xs font-medium tracking-[0.02em] text-muted-foreground lg:text-[13px]">
                        {#if state}<span class="text-foreground">{state}</span>{' · '}{/if}<span class="whitespace-nowrap text-foreground"><span class="underline underline-offset-4 decoration-border-input-hover group-hover:decoration-foreground">{$t('home.discover')}</span> →</span>
                    </span>
                {/if}
            </span>
            {#if c.cover && c.cover.type !== 'video'}
                <img src={c.cover.url} alt={mediaAlt(c.cover, $locale, title)} loading="lazy" class="hidden aspect-[3/2] w-full object-cover lg:block" />
            {/if}
        </a>
    </li>
{/snippet}

{#snippet creditPastRow(c: (typeof data.credits)[number])}
    {@const title = localizedText(c.titleEn, c.titleFr, $locale)}
    <li class="border-t border-border-card">
        <a href="/events/{c.eventId}" class="group grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-5 py-[18px] lg:grid-cols-[280px_minmax(0,1fr)_180px] lg:gap-x-10 lg:py-6">
            <span class="font-mono text-[13px] tracking-[0.02em] text-muted-foreground">{monthOf(c.startDate, c.timeZone)}</span>
            <span class="min-w-0">
                <span class="block font-serif text-[28px] leading-[1.05] lg:text-[44px]">{title}</span>
                <span class="mt-1.5 block text-foreground-alt">{creditLine(localizedText(c.roleEn, c.role, $locale), c.others, words)}</span>
            </span>
            {#if c.cover && c.cover.type !== 'video'}
                <img src={c.cover.url} alt={mediaAlt(c.cover, $locale, title)} loading="lazy" class="hidden aspect-[3/2] w-full object-cover lg:block" />
            {/if}
        </a>
    </li>
{/snippet}

<div>
    <!-- The hero: the portrait edge to edge under a light gradient; the top bar lies over it. -->
    <section data-hero class="relative flex min-h-[540px] flex-col justify-end overflow-hidden bg-[#9a9a9a] text-white lg:min-h-[720px]">
        <Portrait src={portrait} name={name} tone="deep" class="absolute inset-0 h-full" />
        <div aria-hidden="true" class="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,.38),rgba(0,0,0,.08)_28%,rgba(0,0,0,.3)_62%,rgba(0,0,0,.66))]"></div>
        <div class="relative mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-5 pt-32 pb-10 lg:flex-row lg:items-end lg:justify-between lg:gap-12 lg:px-12 lg:pb-14">
            <div class="min-w-0 lg:flex-[7_1_0]">
                <p class="mb-4 text-xs font-medium tracking-[0.15em] uppercase">{heroLine}</p>
                <h1 class="font-serif text-[62px] leading-[0.9] lg:text-[148px]">{name}</h1>
            </div>
            {#if quote}
                <p class="min-w-0 font-serif text-[21px] leading-[1.25] italic lg:flex-[4_1_0] lg:text-[30px]">{quoted(quote, $locale)}</p>
            {/if}
        </div>
    </section>

    <!-- The biography and the facts. -->
    <section class="mx-auto w-full max-w-[1280px] px-5 pt-16 lg:px-12 lg:pt-[88px]">
        <div class="grid items-start gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-24">
            <div class="space-y-5 text-[19px] leading-[1.45] lg:text-[26px]">
                {#each paragraphs as paragraph}
                    <p>{paragraph}</p>
                {/each}
            </div>
            {#if facts.length > 0 || links.length > 0}
                <dl class="border-t border-foreground">
                    {#each facts as fact (fact.label)}
                        <div class="border-b border-border-card py-4">
                            <dt class={label}>{fact.label}</dt>
                            <dd class="mt-1.5">{fact.value}</dd>
                        </div>
                    {/each}
                    {#if links.length > 0}
                        <div class="border-b border-border-card py-4">
                            <dt class={label}>{$t('talents.page.links')}</dt>
                            <dd class="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
                                {#each links as link (link.href)}
                                    <a href={link.href} target="_blank" rel="noopener noreferrer" class="underline underline-offset-4 decoration-border-input-hover hover:decoration-foreground">{link.label}</a>
                                {/each}
                            </dd>
                        </div>
                    {/if}
                </dl>
            {/if}
        </div>
    </section>

    <!-- « Avec Germinal »: the projects credited to the Talent, left out when none. -->
    {#if data.credits.length > 0}
        <section class="mx-auto w-full max-w-[1280px] px-5 pt-20 lg:px-12 lg:pt-[104px]" aria-labelledby="with-germinal">
            <div class="flex flex-wrap items-baseline justify-between gap-3 border-b border-foreground pb-6">
                <h2 id="with-germinal" class="font-serif text-[36px] leading-[1.05] lg:text-[60px]">{$t('talents.page.withGerminal')}</h2>
                <p class="font-mono text-[13px] font-medium tracking-[0.02em] text-muted-foreground">{countsLine}</p>
            </div>
            {#if upcoming.length > 0}
                <p class="mt-10 mb-3.5 {label}">{$t('talents.page.upcoming')}</p>
                <ol class="border-b border-border-card">
                    {#each upcoming as c (c.eventId)}
                        {@render creditRow(c)}
                    {/each}
                </ol>
            {/if}
            {#if past.length > 0}
                <p class="mt-10 mb-3.5 {label}">{$t('talents.page.past')}</p>
                <ol class="border-b border-border-card">
                    {#each past as c (c.eventId)}
                        {@render creditPastRow(c)}
                    {/each}
                </ol>
            {/if}
        </section>
    {/if}

    <!-- « Photographies »: the other media, in colour, each opening the viewer. -->
    {#if photographs.length > 0}
        <section class="mx-auto w-full max-w-[1280px] px-5 pt-20 lg:px-12 lg:pt-[104px]" aria-labelledby="talent-photographs">
            <div class="mb-7 flex flex-wrap items-baseline justify-between gap-3 border-b border-foreground pb-6">
                <h2 id="talent-photographs" class="font-serif text-[36px] leading-[1.05] lg:text-[60px]">{$t('talents.page.photographs')}</h2>
                <p class="font-mono text-[13px] font-medium tracking-[0.02em] text-muted-foreground">{$t('talents.page.photographsCount', { values: { count: photographs.length } })}</p>
            </div>
            <ul class="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {#each photographs as photo, i (photo.id)}
                    <li>
                        <button type="button" class="block w-full" onclick={() => (openAt = i)}>
                            <img src={photo.url} alt={mediaAlt(photo, $locale, name)} loading="lazy" class="block aspect-[4/5] w-full object-cover" />
                        </button>
                    </li>
                {/each}
            </ul>
        </section>
    {/if}

    <!-- « Le vôtre »: a double frame, as on a project's page. -->
    <section class="mx-auto w-full max-w-[1040px] px-3 pt-14 lg:px-12 lg:pt-30" aria-label={$t('events.project.yours')}>
        <div class="border border-foreground p-1.5 lg:p-2.5">
            <div class="border border-foreground px-[18px] pt-[34px] pb-10 text-center lg:px-16 lg:pt-16 lg:pb-[72px]">
                <p class={label}>{$t('events.project.yours')}</p>
                <h2 class="mx-auto mt-4 max-w-[12em] font-serif text-[34px] leading-[1.02] text-balance lg:text-[64px]">{$t('talents.page.askTitle', { values: { name } })}</h2>
                <p class="mx-auto mt-4 max-w-[26em] text-muted-foreground">{$t('events.project.yoursHint')}</p>
                <a href="/contact" class="mt-7 inline-flex min-h-11 items-center bg-foreground px-6 py-3.5 font-medium text-white transition-opacity hover:opacity-85">{$t('manifesto.newProjectCta')} →</a>
            </div>
        </div>
    </section>
</div>

<!-- « Talent suivant »: a full band, the next published Talent in the list's order. -->
{#if data.next}
    <a href="/talents/{data.next.id}" aria-label="{$t('talents.page.nextTalent')} : {nextName}" class="group relative mt-14 block overflow-hidden bg-[#9a9a9a] text-white lg:mt-30">
        <Portrait src={data.next.portraitUrl} name={nextName} tone="deep" class="absolute inset-0 h-full" />
        {#if data.next.portraitUrl}
            <span aria-hidden="true" class="absolute inset-0 bg-black/60"></span>
        {/if}
        <span class="relative block px-5 pt-16 pb-[68px] text-center lg:px-12 lg:pt-28 lg:pb-[120px]">
            <span class="block text-xs font-medium tracking-[0.15em] text-white/85 uppercase">{$t('talents.page.nextTalent')}</span>
            <span class="mt-4 block font-serif text-[42px] leading-[0.98] text-balance lg:text-[104px]">{nextName}</span>
            <span class="mt-4 block text-white/85">{[nextRole, data.next.city].filter(Boolean).join(' · ')}</span>
            <span class="mt-8 inline-block border border-white px-6 py-3.5 font-medium group-hover:underline">{$t('talents.page.seePage')} →</span>
        </span>
    </a>
{/if}

<PhotoViewer photos={photographs} bind:index={openAt} title={name} />
