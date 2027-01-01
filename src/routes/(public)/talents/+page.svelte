<script lang="ts">
    import type { PageData } from "./$types";
    import type { TalentWithMedia } from "#lib/types/talents.ts";
    import type { TalentCredit } from "#lib/utils/talent-credits.ts";
    import { t, locale } from "svelte-i18n";
    import Portrait from "#lib/components/Portrait.svelte";
    import ClosingAside from "#lib/components/ClosingAside.svelte";
    import NewsletterSignup from "#lib/components/NewsletterSignup.svelte";
    import { nameOf, roleOf, quoteOf, quoted } from "#lib/components/home/home.ts";
    import { localizedText } from "#lib/utils/event-text.ts";

    let { data }: { data: PageData } = $props();

    const talents = $derived(data.talents as TalentWithMedia[]);

    // The trades: the distinct categories of the published Talents, in their order.
    const trades = $derived.by(() => {
        const seen = new Map<string, NonNullable<TalentWithMedia["category"]>>();
        for (const talent of talents) {
            if (talent.category && !seen.has(talent.category.id)) seen.set(talent.category.id, talent.category);
        }
        return [...seen.values()];
    });

    let selected = $state<string | null>(null);
    const shown = $derived(selected ? talents.filter((talent) => talent.categoryId === selected) : talents);

    function tradeName(category: { displayNameEn: string; displayNameFr: string }): string {
        return localizedText(category.displayNameEn, category.displayNameFr, $locale);
    }

    function tradeOf(talent: TalentWithMedia): string {
        return talent.category ? tradeName(talent.category) : roleOf(talent, $locale);
    }

    function creditsOf(talentId: string): TalentCredit[] {
        return data.credits[talentId] ?? [];
    }

    // Up to three titles, then « et N autres ».
    function projectTitles(credits: TalentCredit[]): string {
        const titles = credits.map((credit) => localizedText(credit.titleEn, credit.titleFr, $locale));
        const names = titles.slice(0, 3).join(", ");
        const rest = titles.length - Math.min(3, titles.length);
        return rest > 0 ? `${names} ${$t("talents.andOthers", { values: { count: rest } })}` : names;
    }
</script>

<svelte:head>
    <title>{$t("talents.pageTitle")}</title>
    <meta name="description" content={$t("talents.description")} />
</svelte:head>

{#if talents.length === 0}
    <div class="mx-auto w-full max-w-[1280px] px-5 pt-[112px] pb-24 lg:px-12 lg:pt-[136px] lg:pb-[120px]">
        <h1 class="font-serif text-[60px] leading-[0.92] lg:text-[136px]">{$t("talents.title")}</h1>
        <div class="mt-12 grid gap-12 lg:mt-16 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-24">
            <div>
                <p class="font-serif text-[40px] leading-[1.12] lg:text-[52px]">{$t("talents.emptyTitle")}</p>
                <p class="mt-5 max-w-[26em] text-foreground-alt">{$t("talents.emptyText")}</p>
                <div class="mt-8 flex flex-wrap items-center gap-6">
                    <a href="/events" class="bg-foreground px-6 py-3.5 font-medium text-white transition-colors hover:bg-foreground-alt">{$t("talents.seeProjects")} →</a>
                    <a href="/contact" class="font-medium underline underline-offset-4">{$t("talents.writeUs")}</a>
                </div>
            </div>
            <NewsletterSignup tone="ink" />
        </div>
    </div>
{:else}
    <div class="mx-auto w-full max-w-[1280px] px-5 pt-[112px] lg:px-12 lg:pt-[136px]">
        <header class="flex flex-wrap items-end justify-between gap-x-12 gap-y-3.5 pb-7 lg:pb-14">
            <h1 class="font-serif text-[60px] leading-[0.92] lg:text-[136px]">{$t("talents.title")}</h1>
            <div class="max-w-[25em] lg:pb-2.5">
                <p class="font-mono text-xs font-medium tracking-[0.02em] text-foreground-alt lg:text-[13px]">
                    {$t("talents.count", { values: { count: talents.length } })}{#if trades.length >= 2}
                        · {$t("talents.trades", { values: { count: trades.length } })}{/if}
                </p>
                <p class="mt-1.5 text-foreground-alt lg:mt-2.5">{$t("talents.description")}</p>
            </div>
        </header>

        {#if trades.length >= 2}
            <nav aria-label={$t("talents.tradesLabel")} class="flex flex-wrap gap-x-8 gap-y-2.5 pb-7 font-mono text-xs font-medium tracking-[0.02em] lg:pb-7 lg:text-[13px]">
                <button
                    type="button"
                    aria-pressed={selected === null}
                    onclick={() => (selected = null)}
                    class="cursor-pointer underline-offset-[6px] {selected === null ? 'underline' : 'text-muted-foreground'}"
                >{$t("talents.filterAll")}</button>
                {#each trades as trade (trade.id)}
                    <button
                        type="button"
                        aria-pressed={selected === trade.id}
                        onclick={() => (selected = trade.id)}
                        class="cursor-pointer underline-offset-[6px] {selected === trade.id ? 'underline' : 'text-muted-foreground'}"
                    >{tradeName(trade)}</button>
                {/each}
            </nav>
        {/if}

        <ol class="border-b border-foreground/20">
            {#each shown as talent (talent.id)}
                {@const credits = creditsOf(talent.id)}
                {@const quote = quoteOf(talent, $locale)}
                <li class="border-t border-foreground/20 first:border-foreground">
                    <a
                        href="/talents/{talent.id}"
                        class="grid grid-cols-1 items-start gap-3.5 py-6 pb-7 no-underline lg:grid-cols-[280px_minmax(0,1fr)_300px] lg:items-center lg:gap-x-10 lg:gap-y-0 lg:py-10"
                    >
                        <div class="order-1 flex items-baseline justify-between gap-3 lg:block">
                            <span class="block font-serif text-[28px] leading-none lg:text-[44px]">{tradeOf(talent)}</span>
                            {#if talent.city}
                                <span class="block text-xs font-medium tracking-[0.15em] text-muted-foreground uppercase lg:mt-3.5">{talent.city}</span>
                            {/if}
                        </div>

                        <div class="order-3 lg:order-2">
                            <h2 class="font-serif text-[34px] leading-[1.02] lg:text-[60px]">{nameOf(talent)}</h2>
                            {#if quote}
                                <p class="mt-1.5 font-serif text-[19px] leading-[1.3] text-foreground-alt italic lg:mt-2.5 lg:text-2xl">{quoted(quote, $locale)}</p>
                            {/if}
                            {#if credits.length > 0}
                                <p class="mt-2.5 font-mono text-xs font-medium tracking-[0.02em] text-muted-foreground lg:mt-3.5 lg:text-[13px]">
                                    <span class="text-foreground">{$t("talents.projects", { values: { count: credits.length } })}</span>
                                    · {projectTitles(credits)}
                                </p>
                            {/if}
                            <p class="mt-3.5 font-medium lg:mt-[18px]">
                                <span class="underline underline-offset-4">{$t("home.discover")}</span> →
                            </p>
                        </div>

                        <Portrait
                            class="order-2 aspect-[3/2] lg:order-3"
                            src={talent.profileMedia?.type === "image" ? talent.profileMedia.url : null}
                            name={nameOf(talent)}
                        />
                    </a>
                </li>
            {/each}
        </ol>
    </div>

    <ClosingAside
        label={$t("talents.endingLabel")}
        title={$t("talents.endingTitle")}
        text={$t("talents.endingText")}
        href="/events"
        cta={$t("talents.seeProjects")}
    />
{/if}
