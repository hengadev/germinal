<script lang="ts">
    import ProjectIndex from "#lib/components/ProjectIndex.svelte";
    import NewsletterSignup from "#lib/components/NewsletterSignup.svelte";
    import type { PageData } from "./$types";
    import { t } from "svelte-i18n";
    import { firstSentence } from "#lib/utils/event-text.ts";
    import { yearOf } from "#lib/components/home/home.ts";

    let { data }: { data: PageData } = $props();

    // The projects (past Events) set the count and the span of years in the head.
    const projects = $derived.by(() => {
        const now = Date.now();
        return data.events.filter((e) => {
            const end = e.endDate ? new Date(e.endDate) : e.startDate ? new Date(e.startDate) : null;
            return !(end !== null && end.getTime() > now);
        });
    });
    const years = $derived(projects.map(yearOf).filter(Boolean).map(Number));
    const span = $derived.by(() => {
        if (!years.length) return "";
        const first = Math.min(...years);
        const last = Math.max(...years);
        return first === last ? String(first) : `${first} – ${last}`;
    });
    const count = $derived(
        projects.length === 1 ? $t("events.index.countOne") : $t("events.index.countMany", { values: { count: projects.length } })
    );
    const intro = $derived(firstSentence($t("events.description")).first);
</script>

<svelte:head>
    <title>{$t("events.pageTitle")}</title>
    <meta name="description" content={$t("events.description")} />
</svelte:head>

<div class="bg-foreground pt-[72px] text-white">
    <div class="mx-auto max-w-[1280px] px-5 pt-10 pb-0 md:px-12 md:pt-16">
        <header class="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
            <h1 class="m-0 font-serif text-[64px] leading-[0.92] font-normal md:text-[136px]">{$t("events.title")}</h1>
            <div class="max-w-[25em] pb-2.5">
                {#if projects.length}
                    <p class="m-0 font-mono text-[13px] font-medium tracking-[0.02em] text-white/65">{count} · {span}</p>
                {/if}
                <p class="mt-2.5 text-white/65">{intro}</p>
            </div>
        </header>

        <div class="mt-14">
            {#if data.events.length === 0}
                <p class="text-white">{$t("events.noEvents")}</p>
            {:else}
                <ProjectIndex events={data.events} />
            {/if}
        </div>

        <section class="mt-8 grid gap-10 border-t border-white pt-14 pb-20 md:mt-14 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-center md:gap-20 md:pb-28">
            <div>
                <p class="m-0 font-mono text-[13px] font-medium tracking-[0.02em] text-white/65">{$t("events.index.yours")}</p>
                <h2 class="mt-3.5 mb-0 font-serif text-[48px] leading-none font-normal md:text-[76px]">{$t("events.index.yoursTitle")}</h2>
                <p class="mt-5 max-w-[26em] text-white/65">{$t("events.index.firstIdea")}</p>
                <a
                    href="/contact"
                    class="mt-7 inline-block bg-white px-6 py-3.5 font-medium text-foreground no-underline"
                >{$t("manifesto.newProjectCta")} →</a>
            </div>
            <NewsletterSignup tone="outline" />
        </section>
    </div>
</div>
