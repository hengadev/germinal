<script lang="ts">
    import Instagram from "#lib/components/icons/Instagram.svelte";
    import { enhance } from "$app/forms";
    import type { ActionData } from "./$types";
    import { t } from "svelte-i18n";
    import { reveal } from "#lib/actions/reveal.ts";
    import { page } from "$app/state";

    let { form }: { form: ActionData } = $props();

    let isSubmitting = $state(false);
    // Result of the last send, shown in the line kept beside the button.
    let outcome = $state<"" | "sent" | "tooMany" | "failed" | "checkFields">("");

    // The action's English sentences are never shown: the sentence comes from the field and the kind of error.
    function fieldMessage(key: string, raw: string): string {
        if (raw.includes("required")) return $t("contact.form.errors.required");
        if (key === "email" && raw.includes("Invalid")) return $t("contact.form.errors.emailInvalid");
        if (key === "message" && raw.includes("at least")) return $t("contact.form.errors.messageShort");
        if (raw.includes("less than")) return $t("contact.form.errors.tooLong");
        return $t("contact.form.errors.invalid");
    }

    function getFormDataValue(key: string): string {
        if (form && "formData" in form && form.formData) {
            const value = form.formData[key as keyof typeof form.formData];
            return typeof value === "string" ? value : "";
        }
        return "";
    }

    // "" when the field has no error: its line stays in place.
    function getFieldError(key: string): string {
        if (form && "fieldErrors" in form && form.fieldErrors) {
            // zod's flatten(): each field's messages, or undefined.
            const fieldErrors = form.fieldErrors as Record<string, string[] | undefined>;
            const raw = fieldErrors[key]?.[0];
            return raw ? fieldMessage(key, raw) : "";
        }
        return "";
    }

    const fieldClass = "w-full block bg-transparent border-0 border-b border-foreground px-0 py-1.5 h-10 text-base md:text-lg text-foreground focus:outline-none focus:ring-0 min-w-0";
</script>

<svelte:head>
    <title>{$t("contact.pageTitle")}</title>
    <meta name="description" content={$t("contact.description")} />
</svelte:head>

<div class="container mx-auto px-4 md:px-12 pt-16 pb-24 md:pb-32 max-w-[1280px]">
    <div class="grid gap-3 md:gap-4" use:reveal={{ preset: "fade-down" }}>
        <h1 class="font-serif text-[60px] md:text-[136px] leading-[0.92] text-foreground">
            {$t("contact.title")}
        </h1>
        <p class="text-muted-foreground text-base md:text-lg max-w-[26em]">
            {$t("contact.intro")}
        </p>
    </div>

    <div class="mt-8 md:mt-16 grid grid-cols-1 lg:grid-cols-[7fr_4fr] gap-10 lg:gap-28 items-start">
        <form
            method="POST"
            novalidate
            use:enhance={() => {
                isSubmitting = true;
                outcome = "";
                return async ({ result, update }) => {
                    await update();
                    isSubmitting = false;
                    if (result.type === "success") outcome = "sent";
                    else if (result.type === "failure" && result.status === 429) outcome = "tooMany";
                    else if (result.type === "failure" && result.data?.fieldErrors) outcome = "checkFields";
                    else outcome = "failed";
                };
            }}
            use:reveal={{ preset: "fade-up", delay: 100 }}
        >
            <input type="hidden" name="csrf_token" value={page.data.csrfToken} />
            <input type="hidden" name="inquiryType" value="new_project" />

            <div class="absolute -left-[5000px]" aria-hidden="true">
                <label for="website">Website</label>
                <input type="text" id="website" name="website" tabindex="-1" autocomplete="off" />
            </div>

            <label class="block">
                <span class="block font-serif text-2xl md:text-[34px] leading-[1.18] text-foreground">
                    {$t("contact.form.messageLabel")}
                </span>
                <textarea
                    id="message"
                    name="message"
                    required
                    placeholder={$t("contact.form.messagePlaceholder")}
                    value={getFormDataValue("message")}
                    class="mt-3 md:mt-4 block w-full box-border border border-foreground rounded-none p-4 h-[232px] resize-none bg-transparent text-foreground text-base md:text-lg leading-relaxed focus:outline-none focus:ring-0 placeholder:text-muted-foreground"
                ></textarea>
            </label>
            <p class="min-h-5 text-sm text-red-500">{getFieldError("message")}</p>

            <div class="mt-6 md:mt-9 grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4">
                <div>
                    <label for="name" class="block text-sm md:text-[15px] font-medium text-foreground">
                        {$t("contact.form.name")}
                    </label>
                    <input type="text" id="name" name="name" required value={getFormDataValue("name")} class={fieldClass} />
                    <p class="min-h-5 text-sm text-red-500">{getFieldError("name")}</p>
                </div>
                <div>
                    <label for="email" class="block text-sm md:text-[15px] font-medium text-foreground">
                        {$t("contact.form.email")}
                    </label>
                    <input type="email" id="email" name="email" required value={getFormDataValue("email")} class={fieldClass} />
                    <p class="min-h-5 text-sm text-red-500">{getFieldError("email")}</p>
                </div>
                <div class="md:col-span-2">
                    <label for="company" class="block text-sm md:text-[15px] font-medium text-foreground">
                        {$t("contact.form.company")}
                        <span class="font-serif italic font-normal text-muted-foreground">{$t("contact.form.optional")}</span>
                    </label>
                    <input type="text" id="company" name="company" value={getFormDataValue("company")} class={fieldClass} />
                    <p class="min-h-5 text-sm text-red-500">{getFieldError("company")}</p>
                </div>
            </div>

            <div class="mt-8 md:mt-10 flex flex-wrap items-center gap-x-6 gap-y-3">
                <button
                    type="submit"
                    disabled={isSubmitting}
                    class="bg-foreground text-white py-3.5 md:py-4 px-8 font-medium rounded-none hover:bg-foreground-alt transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                    {isSubmitting ? $t("contact.form.sending") : $t("contact.form.send")}
                </button>
                <p class="min-h-5 text-sm md:text-base text-foreground-alt" role="status">
                    {#if outcome === "sent"}
                        {$t("contact.form.thanks")}
                    {:else if outcome === "tooMany"}
                        {$t("contact.form.errors.tooMany")}
                    {:else if outcome === "failed"}
                        {$t("contact.form.errors.failed")}
                    {:else if outcome === "checkFields"}
                        {$t("contact.form.errors.checkFields")}
                    {/if}
                </p>
            </div>
        </form>

        <aside class="border-t border-foreground pt-5 md:pt-6" use:reveal={{ preset: "fade-up", delay: 200 }}>
            <p class="uppercase text-muted-foreground text-xs font-medium tracking-[0.15em]">
                {$t("contact.aside.direct")}
            </p>
            <p class="mt-3 font-serif text-[30px] leading-tight text-foreground break-all">
                <a href="mailto:contact@germinalstudio.co" class="underline-offset-4 hover:underline">contact@germinalstudio.co</a>
            </p>
            <p class="mt-3 flex items-center gap-2 text-foreground-alt">
                <Instagram class="w-4 h-4" />
                <a href="https://www.instagram.com/Germinal.studio/" target="_blank" rel="noopener noreferrer" class="underline-offset-4 hover:underline">
                    {$t("contact.aside.instagram")}
                </a>
            </p>
            <p class="mt-4 italic text-muted-foreground">{$t("contact.aside.location")}</p>
        </aside>
    </div>
</div>
