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
    const mono = "font-mono text-xs font-medium tracking-[0.02em] text-[#767676] md:text-[13px]";
</script>

<svelte:head>
    <title>{$t("events.pageTitle")}</title>
    <meta name="description" content={$t("events.description")} />
</svelte:head>

<div class="pt-[72px]">
    <header class="mx-auto w-full max-w-[1280px] px-5 py-7 md:px-12 md:pt-16 md:pb-14">
        <div class="flex flex-wrap items-end justify-between gap-x-12 gap-y-3.5">
            <h1 class="m-0 font-serif text-[68px] leading-[0.92] font-normal md:text-[136px]">{$t("events.title")}</h1>
            <div class="md:max-w-[25em] md:pb-2.5">
                {#if projects.length}
                    <p class="m-0 {mono}">{count} · {span}</p>
                {/if}
                <p class="mt-2.5 mb-0 text-foreground-alt">{intro}</p>
            </div>
        </div>
    </header>

    <section class="mx-auto w-full max-w-[1280px] px-5 pb-16 md:px-12 md:pb-[120px]">
        {#if data.events.length === 0}
            <p class="mb-10">{$t("events.noEvents")}</p>
        {:else}
            <ProjectIndex events={data.events} />
        {/if}

        <!-- The register's last two lines: the newsletter, then the reader's own project. -->
        <div class="border-b border-foreground">
            <div class="grid gap-2.5 border-t border-foreground py-[22px] md:grid-cols-[96px_minmax(0,1fr)_auto] md:items-center md:gap-x-8 md:py-[34px]">
                <span class={mono}>{$t("newsletterSignup.label")}</span>
                <p class="m-0 font-serif text-[30px] leading-[1.05] text-balance text-[#767676] md:text-[52px]">{$t("newsletterSignup.title")}</p>
                <div class="md:w-[400px]"><NewsletterSignup tone="plain" /></div>
            </div>
            <div class="grid gap-2.5 border-t border-foreground py-[22px] md:grid-cols-[96px_minmax(0,1fr)_auto] md:items-center md:gap-x-8 md:py-[34px]">
                <span class={mono}>{$t("events.index.yours")}</span>
                <p class="m-0 font-serif text-[30px] leading-[1.05] text-balance text-[#767676] md:text-[52px]">{$t("events.index.yoursTitle")}</p>
                <a
                    href="/contact"
                    class="inline-flex min-h-11 items-center justify-self-start bg-foreground px-6 py-3.5 font-medium text-white no-underline transition-opacity hover:opacity-80 md:justify-self-end"
                >{$t("manifesto.newProjectCta")} →</a>
            </div>
        </div>
    </section>
</div>
