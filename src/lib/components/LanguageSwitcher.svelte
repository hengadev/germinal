<script lang="ts">
    import { locale } from "svelte-i18n";

    type Props = {
        scrolled?: boolean;
    };

    let { scrolled = true }: Props = $props();

    let currentLocale = $state<string>("fr");

    locale.subscribe((value) => {
        if (value) currentLocale = value.startsWith("en") ? "en" : "fr";
    });

    function switchLanguage() {
        const newLocale = currentLocale === "en" ? "fr" : "en";
        locale.set(newLocale);
    }
</script>

<!-- The language to switch to, as plain mono type: ink on a white bar, white on a photograph or on black. -->
<button
    onclick={switchLanguage}
    class="flex min-h-11 items-center px-2 font-mono text-[13px] font-medium tracking-[0.02em] uppercase transition-opacity hover:opacity-70 {scrolled
        ? 'text-foreground'
        : 'text-white'}"
    title="Switch language / Changer de langue"
    aria-label={currentLocale === "en" ? "Passer en français" : "Switch to English"}
>
    {currentLocale === "en" ? "FR" : "EN"}
</button>
