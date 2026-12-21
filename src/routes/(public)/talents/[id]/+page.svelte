<script lang="ts">
import { Globe } from "@lucide/svelte"
import Instagram from "#lib/components/icons/Instagram.svelte"
    import EventGallery from "#lib/components/EventGallery.svelte";
import type {Component} from "svelte"
    import type { PageData } from "./$types";
    import { t, locale } from 'svelte-i18n';
    import { mediaAlt } from '#lib/utils/media-alt.ts';
    import { reveal } from '#lib/actions/reveal.ts';
    import { page } from '$app/state';
    import { safeSocialLinks } from '#lib/utils/social-links.ts';

    let { data }: { data: PageData } = $props();

    // Only absolute http(s) links are rendered, whatever is stored.
    let socialLinks = $derived(safeSocialLinks(data.talent.socialLinks));

    let specializations = $derived(() => {
        const specs = $locale === 'en'
            ? (data.talent.specializationsEn || '[]')
            : (data.talent.specializationsFr || '[]');
        return JSON.parse(specs);
    });

    function getTalentField(field: 'role' | 'bio' | 'quote'): string {
        const enField = (field + 'En') as 'roleEn' | 'bioEn' | 'quoteEn';
        const frField = (field + 'Fr') as 'roleFr' | 'bioFr' | 'quoteFr';
        return $locale === 'en' ? (data.talent[enField] || '') : (data.talent[frField] || '');
    }

    let ogTitle = $derived(`${data.talent.firstName} ${data.talent.lastName} | Germinal`);
    let ogDescription = $derived(getTalentField('bio').slice(0, 200));
    let ogImage = $derived(data.talent.profileMedia?.url);
    let ogUrl = $derived(page.url.href);
</script>

<svelte:head>
    <title>{ogTitle}</title>
    <meta name="description" content={getTalentField('bio').slice(0, 160)} />

    <!-- Open Graph -->
    <meta property="og:type" content="profile" />
    <meta property="og:site_name" content="Germinal" />
    <meta property="og:title" content={ogTitle} />
    <meta property="og:description" content={ogDescription} />
    <meta property="og:url" content={ogUrl} />
    {#if ogImage}
        <meta property="og:image" content={ogImage} />
        <meta property="og:image:alt" content="{data.talent.firstName} {data.talent.lastName}" />
    {/if}

    <!-- Twitter Card -->
    <meta name="twitter:card" content={ogImage ? 'summary_large_image' : 'summary'} />
    <meta name="twitter:title" content={ogTitle} />
    <meta name="twitter:description" content={ogDescription} />
    {#if ogImage}
        <meta name="twitter:image" content={ogImage} />
    {/if}
</svelte:head>

{#snippet socialLinksIcon(href: string, Icon: Component)}
    <div class="text-muted-foreground hover:text-foreground-alt rounded-full border border-border-input hover:border-foreground-alt p-2">
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
        >
            <Icon size={16}/>
        </a>
    </div>
{/snippet}

<article class="container mx-auto px-4 py-32 max-w-8xl">
    <div class="flex flex-col md:flex-row gap-12 mb-8">
        <div class="flex flex-col items-center md:items-start gap-6" use:reveal={{ preset: 'fade-in-scale' }}>
            {#if data.talent.profileMedia}
                <div class="w-full md:w-96 aspect-3/4 flex-shrink-0">
                    <img
                        src={data.talent.profileMedia.url}
                        alt={mediaAlt(data.talent.profileMedia, $locale, `${data.talent.firstName} ${data.talent.lastName}`)}
                        class="w-full h-full object-cover"
                    />
                </div>
            {:else}
                <div
                    class="w-full md:w-96 aspect-3/4 flex-shrink-0 bg-muted rounded-lg flex items-center justify-center"
                >
                    <span class="text-muted-foreground text-6xl">👤</span>
                </div>
            {/if}
            {#if Object.keys(socialLinks).length > 0}
                <div class="flex items-center gap-4">
                    {#if socialLinks.instagram}
                        {@render socialLinksIcon(socialLinks.instagram, Instagram)}
                    {/if}
                    {#if socialLinks.website}
                        {@render socialLinksIcon(socialLinks.website, Globe)}
                    {/if}
                </div>
            {/if}
        </div>
        <div class="flex-1" use:reveal={{ preset: 'fade-up', delay: 100 }}>
            <div class="flex justify-between items-end">
                <div class="grid gap-2">
                    <h1 class="text-5xl font-serif mb-2">
                        {data.talent.firstName}
                        {data.talent.lastName}
                    </h1>
                    <p class="text-xl text-muted-foreground mb-4">{getTalentField('role')}</p>
                </div>
                {#if data.talent.city || data.talent.country}
                    <div>
                        <p class="text-muted-foreground">{$t('talents.basedIn')}</p>
                        <p class="text-foreground-alt">
                            {#if data.talent.city && data.talent.country}
                                {data.talent.city}, {data.talent.country}
                            {:else if data.talent.city}
                                {data.talent.city}
                            {:else}
                                {data.talent.country}
                            {/if}
                        </p>
                    </div>
                {/if}
            </div>
            <div class="my-8 border border-border-input/60 w-full"></div>
            <div class="grid gap-6">
                {#if getTalentField('quote')}
                    <p class="text-lg text-foreground leading-relaxed font-medium">"{getTalentField('quote')}"</p>
                {/if}
                <p class="font-normal text-muted-foreground leading-relaxed">
                    {getTalentField('bio')}
                </p>
                {#if data.talent.category || specializations().length > 0}
                    <div class="my-8 border border-border-input/60 w-full"></div>
                    <div class="grid gap-4">
                        {#if data.talent.category}
                            <div class="flex flex-wrap items-center gap-2">
                                <span class="text-muted-foreground uppercase text-sm">{$t('talents.category')}:</span>
                                <span class="text-foreground text-sm font-medium">
                                    {$locale === 'en' ? data.talent.category.displayNameEn : data.talent.category.displayNameFr}
                                </span>
                            </div>
                        {/if}
                        {#if specializations().length > 0}
                            <div class="flex flex-wrap gap-2">
                                {#each specializations() as spec}
                                    <span class="px-3 py-1 bg-surface-hover text-foreground-alt rounded-full text-sm">
                                        {spec}
                                    </span>
                                {/each}
                            </div>
                        {/if}
                    </div>
                {/if}
            </div>
        </div>
    </div>

    {#if data.talent.media && data.talent.media.length > 0}
        <section class="mt-12" use:reveal={{ preset: 'fade-up', delay: 200 }}>
            <h2 class="text-3xl font-serif mb-6">{$t('talents.gallery')}</h2>
            <EventGallery media={data.talent.media} fallbackAlt="{data.talent.firstName} {data.talent.lastName}" />
        </section>
    {/if}
</article>
