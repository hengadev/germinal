<script lang="ts">
    import {
        ArrowRight,
        Globe,
        CheckCircle,
        AlertCircle,
        type LucideIcon,
    } from "@lucide/svelte";
    import Instagram from "#lib/components/icons/Instagram.svelte";
    import { enhance } from "$app/forms";
    import type { ActionData } from "./$types";
    import { t } from "svelte-i18n";
    import { reveal } from "#lib/actions/reveal.ts";
    import { page } from "$app/state";

    let { form }: { form: ActionData } = $props();

    const filterKeys = ["collaboration", "newProject", "joinRoster", "privateEvent", "other"];
    const filterValues = [
        "collaboration",
        "new_project",
        "join_roster",
        "private_event",
        "other",
    ];
    const privateEventIndex = filterValues.indexOf("private_event");
    let filters = $derived(
        filterKeys.map((key) => $t(`contact.filters.${key}`)),
    );
    // A link can choose the subject: /contact?subject=new_project.
    let selectedIndex = $state(Math.max(filterValues.indexOf(page.url.searchParams.get("subject") ?? ""), 0));
    let isSubmitting = $state(false);

    interface Link {
        href: string;
        Icon: LucideIcon;
    }

    let links: Link[] = [
        { href: "https://www.instagram.com/Germinal.studio/", Icon: Instagram },
        { href: "https://germinalstudio.co", Icon: Globe },
    ];

    function isPrivateEvent(): boolean {
        return selectedIndex === privateEventIndex;
    }

    function getInquiryTypeValue(): string {
        return filterValues[selectedIndex];
    }

    // Helper to get form data value safely
    function getFormDataValue(key: string): string {
        if (form && "formData" in form && form.formData) {
            const value = form.formData[key as keyof typeof form.formData];
            return typeof value === "string" ? value : "";
        }
        return "";
    }

    // Helper to get field error safely
    function getFieldError(key: string): string | undefined {
        if (form && "fieldErrors" in form && form.fieldErrors) {
            // zod's flatten(): each field's messages, or undefined.
            const fieldErrors = form.fieldErrors as Record<string, string[] | undefined>;
            return fieldErrors[key]?.[0];
        }
        return undefined;
    }

    // Helper to check if field has error
    function hasFieldError(key: string): boolean {
        return getFieldError(key) !== undefined;
    }

    // Helper to get filter button class string
    function getFilterButtonClass(isSelected: boolean): string {
        return `px-3 py-1.5 md:px-4 md:py-2 text-sm md:text-base cursor-pointer border rounded-full touch-action-manipulation ${
            isSelected
                ? "bg-foreground text-white border-foreground"
                : "text-muted-foreground border-border-input"
        }`;
    }
</script>

<svelte:head>
    <title>{$t("contact.pageTitle")}</title>
    <meta name="description" content={$t("contact.description")} />
</svelte:head>

{#snippet asidePart(title: string, content: string)}
    <div>
        <p class="uppercase text-muted-foreground text-xxs md:text-xs">{title}</p>
        <p class="text-foreground-alt font-bold text-sm md:text-base">{content}</p>
    </div>
{/snippet}

{#snippet tag(content: string, index: number)}
    <button
        type="button"
        class={getFilterButtonClass(selectedIndex === index)}
        data-filter-index={index}
    >
        <p class="capitalize">{content}</p>
    </button>
{/snippet}

<div class="container mx-auto px-4 py-32 max-w-8xl">
    <div class="mb-8 lg:mb-16 grid gap-4" use:reveal={{ preset: "fade-down" }}>
        <h1 class="text-3xl lg:text-4xl font-serif">{$t("contact.title")}</h1>
        <p class="text-muted-foreground text-base lg:text-lg max-w-160">
            {$t("contact.description")}
        </p>
    </div>

    <div
        class="mt-12 lg:mt-24 grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-12 lg:gap-24"
    >
        <section
            class="flex flex-col gap-6 lg:gap-12"
            use:reveal={{ preset: "fade-up", delay: 100 }}
        >
            <div class="grid gap-6 lg:gap-8">
                {@render asidePart(
                    $t("contact.sidebar.generalInquiries"),
                    "contact@germinalstudio.co",
                )}
                {@render asidePart(
                    $t("contact.sidebar.pressMedia"),
                    "contact@germinalstudio.co",
                )}
                <div class="grid gap-2">
                    <p class="uppercase text-muted-foreground text-xxs md:text-xs">
                        {$t("contact.sidebar.followUs")}
                    </p>
                    <div class="flex items-center gap-3 md:gap-4">
                        {#each links as link}
                            <a
                                href={link.href}
                                target="_blank"
                                class="rounded-full p-1.5 md:p-2 border border-border-input-hover"
                                rel="noopener noreferrer"
                            >
                                <link.Icon class="w-3.5 h-3.5 md:w-4 md:h-4" />
                            </a>
                        {/each}
                    </div>
                </div>
            </div>
        </section>

        <div class="grid gap-6 lg:gap-8">
            {#if form?.success || form?.error}
                <section class="grid gap-6 lg:gap-8">
                    {#if form?.success}
                        <div
                            class="flex items-start gap-3 p-3 md:p-4 bg-green-50 border border-green-200 rounded-lg text-sm md:text-base"
                        >
                            <CheckCircle
                                class="text-green-600 shrink-0 w-4.5 h-4.5 md:w-5 md:h-5"
                            />
                            <p class="text-green-800">{form.message}</p>
                        </div>
                    {/if}

                    {#if form?.error}
                        <div
                            class="flex items-start gap-3 p-3 md:p-4 bg-red-50 border border-red-200 rounded-lg text-sm md:text-base"
                        >
                            <AlertCircle
                                class="text-red-600 shrink-0 w-4.5 h-4.5 md:w-5 md:h-5"
                            />
                            <p class="text-red-800">{form.error}</p>
                        </div>
                    {/if}
                </section>
            {/if}

            <section class="grid gap-4">
                <p class="text-sm lg:text-base">{$t("contact.regarding")}</p>
                <div class="flex flex-wrap items-center gap-3" on:click={(e) => {
                    const button = (e.target as Element | null)?.closest('button[data-filter-index]');
                    if (button) {
                        const index = parseInt(button.getAttribute('data-filter-index')!);
                        selectedIndex = index;
                    }
                }}>
                    {#each filters as filter, index}
                        {@render tag(filter, index)}
                    {/each}
                </div>
            </section>

            <section>
                <form
                method="POST"
                class="space-y-8 md:space-y-12 mt-6 md:mt-8"
                novalidate
                use:enhance={() => {
                    return async ({ update }) => {
                        isSubmitting = true;
                        await update();
                        isSubmitting = false;
                    };
                }}
            >
                <input
                    type="hidden"
                    name="csrf_token"
                    value={page.data.csrfToken}
                />
                <input
                    type="hidden"
                    name="inquiryType"
                    value={getInquiryTypeValue()}
                />

                <div
                    style="position: absolute; left: -5000px;"
                    aria-hidden="true"
                >
                    <label for="website">Website</label>
                    <input
                        type="text"
                        id="website"
                        name="website"
                        tabindex="-1"
                        autocomplete="off"
                    />
                </div>

                <div
                    class="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-16"
                    use:reveal={{ preset: "fade-up", delay: 200 }}
                >
                    <div class="grid gap-2">
                        <label
                            for="name"
                            class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                        >
                            {$t("contact.form.name")}
                            <span class="text-red-500">*</span>
                        </label>
                        <input
                            type="text"
                            id="name"
                            name="name"
                            required
                            value={getFormDataValue("name")}
                            class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border {hasFieldError(
                                'name',
                            )
                                ? 'border-b-red-500'
                                : ''}"
                        />
                        {#if getFieldError("name")}
                            <p class="text-red-500 text-xs md:text-sm">
                                {getFieldError("name")}
                            </p>
                        {/if}
                    </div>

                    <div class="grid gap-2">
                        <label
                            for="email"
                            class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                        >
                            {$t("contact.form.email")}
                            <span class="text-red-500">*</span>
                        </label>
                        <input
                            type="email"
                            id="email"
                            name="email"
                            required
                            value={getFormDataValue("email")}
                            class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border {hasFieldError(
                                'email',
                            )
                                ? 'border-b-red-500'
                                : ''}"
                        />
                        {#if getFieldError("email")}
                            <p class="text-red-500 text-xs md:text-sm">
                                {getFieldError("email")}
                            </p>
                        {/if}
                    </div>
                </div>

                <div use:reveal={{ preset: "fade-up", delay: 250 }}>
                    <label
                        for="company"
                        class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                    >
                        {$t("contact.form.company")}
                    </label>
                    <input
                        type="text"
                        id="company"
                        name="company"
                        value={getFormDataValue("company")}
                        class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border {hasFieldError(
                            'company',
                        )
                            ? 'border-b-red-500'
                            : ''}"
                    />
                    {#if getFieldError("company")}
                        <p class="text-red-500 text-xs md:text-sm">
                            {getFieldError("company")}
                        </p>
                    {/if}
                </div>

                {#if isPrivateEvent()}
                    <div
                        class="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-16"
                        use:reveal={{ preset: "fade-up", delay: 275 }}
                    >
                        <div class="grid gap-2">
                            <label
                                for="occasion"
                                class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                            >
                                {$t("contact.form.occasion")}
                            </label>
                            <input
                                type="text"
                                id="occasion"
                                name="occasion"
                                value={getFormDataValue("occasion")}
                                class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border"
                            />
                        </div>
                        <div class="grid gap-2">
                            <label
                                for="guestCount"
                                class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                            >
                                {$t("contact.form.guestCount")}
                            </label>
                            <input
                                type="number"
                                id="guestCount"
                                name="guestCount"
                                min="1"
                                value={getFormDataValue("guestCount")}
                                class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border {hasFieldError(
                                    'guestCount',
                                )
                                    ? 'border-b-red-500'
                                    : ''}"
                            />
                            {#if getFieldError("guestCount")}
                                <p class="text-red-500 text-xs md:text-sm">
                                    {getFieldError("guestCount")}
                                </p>
                            {/if}
                        </div>
                        <div class="grid gap-2">
                            <label
                                for="preferredDates"
                                class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                            >
                                {$t("contact.form.preferredDates")}
                            </label>
                            <input
                                type="text"
                                id="preferredDates"
                                name="preferredDates"
                                value={getFormDataValue("preferredDates")}
                                class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border"
                            />
                        </div>
                        <div class="grid gap-2">
                            <label
                                for="budget"
                                class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                            >
                                {$t("contact.form.budget")}
                            </label>
                            <input
                                type="text"
                                id="budget"
                                name="budget"
                                value={getFormDataValue("budget")}
                                class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border"
                            />
                        </div>
                    </div>
                {/if}

                <div use:reveal={{ preset: "fade-up", delay: 300 }}>
                    <label
                        for="message"
                        class="block text-xs md:text-sm font-medium text-foreground-alt mb-2"
                    >
                        {$t("contact.form.message")}
                        <span class="text-red-500">*</span>
                    </label>
                    <textarea
                        id="message"
                        name="message"
                        rows="5"
                        required
                        value={getFormDataValue("message")}
                        class="w-full px-3 md:px-4 py-2 text-base md:text-sm border-b border-b-border-input-hover focus:outline-none focus:ring-0 focus:shadow-none focus:border-b-border {hasFieldError(
                            'message',
                        )
                            ? 'border-b-red-500'
                            : ''}"
                    ></textarea>
                    {#if getFieldError("message")}
                        <p class="text-red-500 text-xs md:text-sm">
                            {getFieldError("message")}
                        </p>
                    {/if}
                </div>

                <div use:reveal={{ preset: "fade-up", delay: 350 }}>
                    <button
                        type="submit"
                        disabled={isSubmitting}
                        class="flex gap-3 md:gap-4 items-center justify-center bg-foreground text-white py-3 md:py-4 px-6 md:px-8 rounded-none hover:bg-foreground-alt transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed w-full md:w-auto"
                    >
                        <p class="text-sm md:text-base">
                            {isSubmitting
                                ? $t("contact.form.sending")
                                : $t("contact.form.send")}
                        </p>
                        <ArrowRight class="w-4 h-4" />
                    </button>
                </div>
                </form>
            </section>
        </div>
    </div>
</div>
