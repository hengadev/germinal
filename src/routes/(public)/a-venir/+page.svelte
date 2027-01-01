<script lang="ts">
    // « À venir » (issue 091): the programme of the upcoming Events (board AV1),
    // or, with none to come, the word that they are being prepared (board AV0).
    import UpcomingProgramme from "#lib/components/UpcomingProgramme.svelte";
    import ClosingAside from "#lib/components/ClosingAside.svelte";
    import NewsletterSignup from "#lib/components/NewsletterSignup.svelte";
    import type { PageData } from "./$types";
    import { t, locale } from "svelte-i18n";
    import { reveal } from "#lib/actions/reveal.ts";
    import { pageLang } from "#lib/utils/event-page.ts";
    import { spanOf } from "#lib/utils/upcoming.ts";

    let { data }: { data: PageData } = $props();

    const count = $derived(
        data.events.length === 1
            ? $t("aVenir.countOne", { values: { span: spanOf(data.events, pageLang($locale)) } })
            : $t("aVenir.countMany", { values: { count: data.events.length, span: spanOf(data.events, pageLang($locale)) } })
    );
</script>

<svelte:head>
    <title>{$t("aVenir.pageTitle")}</title>
    <meta name="description" content={$t("aVenir.intro")} />
</svelte:head>

<div class="mx-auto w-full max-w-[1280px] px-5 pt-[112px] lg:px-12 lg:pt-[136px]">
    <header class="flex flex-wrap items-end justify-between gap-x-12 gap-y-6" use:reveal={{ preset: "fade-down" }}>
        <h1 class="font-serif text-[60px] leading-[0.92] lg:text-[136px]">{$t("aVenir.title")}</h1>
        <div class="max-w-[25em] pb-2.5">
            {#if data.events.length > 0}
                <p class="font-mono text-xs font-medium tracking-[0.02em] text-foreground-alt lg:text-[13px]">{count}</p>
            {/if}
            <p class="mt-2.5 text-foreground-alt">{$t("aVenir.intro")}</p>
        </div>
    </header>

    {#if data.events.length === 0}
        <div class="mt-14 grid gap-12 border-t border-foreground pt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-24 pb-28">
            <div>
                <p class="font-serif text-[40px] leading-[1.12] lg:text-[52px]">{$t("aVenir.empty")}</p>
                <p class="mt-5 max-w-[26em] text-foreground-alt">{$t("aVenir.emptyNote")}</p>
                <div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                    <a href="/events" class="inline-block bg-foreground px-6 py-3.5 font-medium text-white transition-colors hover:bg-foreground-alt">{$t("aVenir.emptyProjects")} →</a>
                    <a href="/contact" class="font-medium underline underline-offset-4 hover:text-foreground-alt">{$t("aVenir.emptyContact")}</a>
                </div>
            </div>
            <NewsletterSignup tone="ink" />
        </div>
    {:else}
        <section class="mt-14 pb-28 lg:mt-16">
            <UpcomingProgramme events={data.events} schedules={data.schedules} />
        </section>
    {/if}
</div>

{#if data.events.length > 0}
    <ClosingAside
        label={$t("aVenir.endLabel")}
        title={$t("aVenir.endTitle")}
        text={$t("aVenir.endText")}
        href="/events"
        cta={$t("aVenir.emptyProjects")}
    />
{/if}
