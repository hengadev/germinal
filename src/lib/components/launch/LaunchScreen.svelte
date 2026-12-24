<!--
    The launch screen of the Admin and Staff apps, « Le fondu »: the logo on ink with the app's
    name under it (both apps share one icon), held until the app under it is ready, then faded
    out. Nothing moves.

    It is one screen from the tap on the icon to the app, as in a native app:
    - It is part of the page the server sends (`screen`, from the layout's load: launch-screen.ts
      on the server decides which page gets one), so it is the first thing painted.
    - An installed app on iPhone opens on a startup image that is a picture of this very screen
      (startup-images.ts), and this one takes over in the same place: the logo is there from the
      first instant and never appears to change. On Android the system shows its own splash, so
      this screen stays out (app.html).
    - It leaves once the page is `ready` and it has been seen for a moment. Should the script
      never come, it leaves by itself: the app is not held behind it for long.

    It plays once per opening of the app: the layouts mark the session (session.ts) and the
    script in app.html hides the screen on every later page load of that session. A tap or a key
    press ends it at once.

    Rendered by the root layout, beside the page and not inside it: see the note there.
-->
<script lang="ts">
    import Logo from '#lib/components/Logo.svelte';

    let {
        screen,
        ready
    }: {
        /** `label`: the app's name, outlined in the logo's own units (the `d` of an SVG path). */
        screen: { label: string } | null | undefined;
        /** The page under the screen is the one to show: its script has run, its texts are there. */
        ready: boolean;
    } = $props();

    /** On screen at least this long, counted from the page's first paint. */
    const HOLD = 560;
    /** When the screen leaves by itself: the delay of `launch-fade` below. */
    const FALLBACK = 4000;

    let el = $state<HTMLElement>();
    let leaving = $state(false);
    let over = $state(false);
    const end = () => (over = true);

    // Already out when the script arrives: hidden by app.html, or gone by itself.
    $effect(() => {
        if (!el) return;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') over = true;
    });

    $effect(() => {
        if (!screen || !ready || leaving || over) return;
        const painted = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
        const seen = performance.now() - painted;
        // Too late: the screen is leaving by itself, leave it to.
        if (seen >= FALLBACK) return;
        const timer = setTimeout(() => (leaving = true), Math.max(0, HOLD - seen));
        return () => clearTimeout(timer);
    });

    $effect(() => {
        if (!screen || over) return;
        window.addEventListener('keydown', end);
        return () => window.removeEventListener('keydown', end);
    });
</script>

{#if screen && !over}
    <div
        bind:this={el}
        class="launch"
        class:leaving
        aria-hidden="true"
        onpointerdown={end}
        onanimationend={end}
    >
        <!-- Drawn again, to the pixel, by startup-images.mjs for the iPhone startup images:
             keep the two in step. -->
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
        /* On an installed iPhone app, the height of the status bar (app.html): the logo then
           sits in the middle of the whole display, where the startup image has it. */
        padding-bottom: var(--launch-bar, 0px);
        /* By itself, when the script that should send it away never comes. */
        animation: launch-fade 280ms cubic-bezier(0.4, 0, 0.2, 1) 4000ms forwards;
    }

    /* Sent away by the script: the page under it is ready. */
    .launch.leaving {
        animation: launch-leave 280ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
    }

    /* Set by app.html: a later page load of the session, or an installed app on Android. */
    :global(html.no-launch) .launch {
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

    /* Both end hidden, so the app under the screen takes every tap even if this node is never
       removed. Two names for one fade: changing the name is what starts it anew. */
    @keyframes launch-fade {
        to {
            opacity: 0;
            visibility: hidden;
        }
    }
    @keyframes launch-leave {
        to {
            opacity: 0;
            visibility: hidden;
        }
    }

    /* A fade is not movement: it stays, shorter and even. */
    @media (prefers-reduced-motion: reduce) {
        .launch {
            animation: launch-fade 220ms linear 4000ms forwards;
        }
        .launch.leaving {
            animation: launch-leave 220ms linear forwards;
        }
    }
</style>
