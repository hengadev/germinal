<!--
    The launch screen of the Admin and Staff apps, « Le fondu »: the logo on ink with the app's
    name under it (both apps share one icon), held for a moment, then faded out over the app.
    Nothing moves.

    It is part of the page the server sends (`screen`, from the layout's load: launch-screen.ts
    on the server decides which page gets one), so it is the first thing painted, and it leaves
    through CSS alone: the app is never held behind it, whatever JavaScript does. It plays once
    per opening of the app: the layouts mark the session (session.ts) and the script in app.html
    hides the screen on every later page load of that session. A tap or a key press ends it at
    once.

    Rendered by the root layout, beside the page and not inside it: see the note there.
-->
<script lang="ts">
    import Logo from '#lib/components/Logo.svelte';

    /** `label`: the app's name, outlined in the logo's own units (the `d` of an SVG path). */
    let { screen }: { screen: { label: string } | null | undefined } = $props();

    /** Past the hold and the fade (840 ms): the screen is over, however it ended. */
    const OVER_AFTER = 1000;

    let over = $state(false);
    const end = () => (over = true);

    $effect(() => {
        if (!screen || over) return;
        window.addEventListener('keydown', end);
        const timer = setTimeout(end, OVER_AFTER);
        return () => {
            window.removeEventListener('keydown', end);
            clearTimeout(timer);
        };
    });
</script>

{#if screen && !over}
    <div class="launch" aria-hidden="true" onpointerdown={end}>
        <div class="lockup">
            <Logo class="block h-auto w-full" />
            <!-- Continues the logo's drawing downwards, in the same units: the two stay in proportion. -->
            <svg class="label" xmlns="http://www.w3.org/2000/svg" viewBox="0 -45.8 403.2 47.3">
                <path d={screen.label} />
            </svg>
        </div>
    </div>
{/if}

<style>
    .launch {
        position: fixed;
        inset: 0;
        /* Above everything, popovers (10000) included. */
        z-index: 10001;
        display: grid;
        place-items: center;
        /* Ink and paper in both themes: it is the brand's screen, not the back office's. */
        background: #171717;
        color: #fff;
        animation: launch-fade 280ms cubic-bezier(0.4, 0, 0.2, 1) 560ms forwards;
    }

    /* Set by app.html once the app has opened in this session: a reload shows no launch screen. */
    :global(html.launched) .launch {
        display: none;
    }

    .lockup {
        width: min(60vw, 320px);
    }

    .label {
        display: block;
        width: 100%;
        height: auto;
        fill: currentColor;
        opacity: 0.7;
    }

    /* Ends hidden, so the app under it takes every tap even if this node is never removed. */
    @keyframes launch-fade {
        to {
            opacity: 0;
            visibility: hidden;
        }
    }

    /* A fade is not movement: it stays, shorter and even. */
    @media (prefers-reduced-motion: reduce) {
        .launch {
            animation: launch-fade 220ms linear 600ms forwards;
        }
    }
</style>
