<script lang="ts">
	// The panel that comes from the bottom of a phone. Taller than the screen lets it be, it
	// scrolls under the finger. Its last buttons go in a `<div data-drawer-end>`, at the very end
	// of what it holds: they stay in sight.
	import { onDestroy, getContext } from 'svelte';
	import { browser } from '$app/env';
	import { trapTab } from '#lib/actions/hold-tab.ts';
	import { createVerticalSwipeHandler } from '#lib/utils/swipe.ts';

	interface Props {
		isOpen?: boolean;
		/** What a screen reader calls the window. */
		label?: string;
		children?: import('svelte').Snippet;
	}

	let { children, label, isOpen = $bindable(false) }: Props = $props();

	// Layouts that use a scroll-jail (overflow on a container, not body) should set
	// this context to false so we don't apply scroll locking at all.
	const lockBodyScroll = (getContext<boolean>('drawer-lock-body-scroll') ?? true);

	let drawerEl: HTMLElement | null = null;
	let renderChildren = $state(false);
	let closeTimer: ReturnType<typeof setTimeout> | undefined;
	let scrollLocked = false;
	/** Focused before opening: focused again on close. */
	let returnFocus: HTMLElement | null = null;

	// Must match .drawer transition duration in <style>
	const TRANSITION_MS = 300;

	function handleKeydown(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.key === 'Escape') {
			isOpen = false;
		}
	}

	/** The window has the focus when it opens, and gives it back unless it went elsewhere. */
	function takeFocus() {
		if (drawerEl?.contains(document.activeElement)) return;
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		drawerEl?.focus({ preventScroll: true });
	}

	function giveFocusBack() {
		const active = document.activeElement;
		if (returnFocus && (active === document.body || drawerEl?.contains(active))) {
			returnFocus.focus({ preventScroll: true });
			// It cannot take it: never left on what is no longer on screen.
			if (document.activeElement instanceof HTMLElement && drawerEl?.contains(document.activeElement)) document.activeElement.blur();
		}
		returnFocus = null;
	}

	function preventBodyTouchMove(e: TouchEvent) {
		if (drawerEl && drawerEl.contains(e.target as Node)) return;
		e.preventDefault();
	}

	function lockScroll() {
		document.body.style.overflow = 'hidden'; // desktop fallback
		document.addEventListener('touchmove', preventBodyTouchMove, { passive: false });
		scrollLocked = true;
	}

	function unlockScroll() {
		document.body.style.overflow = '';
		document.removeEventListener('touchmove', preventBodyTouchMove);
		// Flush iOS Safari's touch hit-test cache after unlocking.
		void document.body.getBoundingClientRect();
		scrollLocked = false;
	}

	$effect(() => {
		if (!browser) return;
		if (isOpen) {
			clearTimeout(closeTimer);
			renderChildren = true;
			if (lockBodyScroll) lockScroll();
			takeFocus();
		} else if (scrollLocked || renderChildren) {
			giveFocusBack();
			closeTimer = setTimeout(() => {
				if (lockBodyScroll) unlockScroll();
				renderChildren = false;
			}, TRANSITION_MS);
		}
	});

	onDestroy(() => {
		clearTimeout(closeTimer);
		if (!browser) return;
		if (scrollLocked) unlockScroll();
	});

	let height = $state(0);
	/** Taller than the screen lets it be: a finger scrolls it. */
	const scrolls = $derived.by(() => height > 0 && drawerEl !== null && drawerEl.scrollHeight > drawerEl.clientHeight);
	/** What has its own gesture: its text to select or to scroll, its list to open. */
	const FIELDS = 'input, textarea, select, [contenteditable]';

	const onSwipe = (direction: 'top' | 'bottom') => {
		if (direction === 'bottom') isOpen = false;
	};

	const closeSwipeAction = createVerticalSwipeHandler(onSwipe, {
		// Pulled down from its top, it closes; from lower, it goes back up.
		counts: (event) => (drawerEl?.scrollTop ?? 0) <= 0 && !(event.target as Element).closest(FIELDS)
	});
</script>

<!--
	Overlay and drawer are always in the DOM (not inside {#if}).
	CSS transitions handle animation. pointer-events:none when closed ensures
	touches are never dispatched to the hidden elements — removing a DOM node
	mid-touch-sequence on iOS Safari corrupts the entire touch-dispatch state
	until the page is reloaded.
-->
<div
	class="overlay"
	class:visible={isOpen}
	onclick={() => (isOpen = false)}
	aria-hidden="true"
></div>
<div
	class="drawer"
	bind:this={drawerEl}
	{@attach isOpen && trapTab}
	class:visible={isOpen}
	bind:clientHeight={height}
	style:touch-action={scrolls ? 'pan-y' : 'none'}
	use:closeSwipeAction.action
	role="dialog"
	aria-label={label}
	aria-modal={isOpen}
	aria-hidden={!isOpen}
	inert={!isOpen}
	tabindex="-1"
	onkeydown={handleKeydown}
>
	{#if renderChildren}
		{@render children?.()}
	{/if}
</div>

<style>
	.overlay {
		position: fixed;
		margin: 0;
		top: 0;
		left: 0;
		height: 100%;
		width: 100vw;
		background: rgba(0, 0, 0, 0.5);
		opacity: 0;
		pointer-events: none;
		z-index: 9998;
		transition: opacity 300ms;
	}
	.overlay.visible {
		opacity: 1;
		pointer-events: auto;
	}

	.drawer {
		--border-top-radius: 1.875rem;
		position: fixed;
		margin: 0;
		bottom: 0;
		left: 0;
		width: 100%;
		/* `vh` counts what the bars of a phone's browser hide: the top would be under them. */
		max-height: 90vh;
		max-height: 90dvh;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 1rem;
		/* A field reached with the keyboard, or refused, is not left under the title or the last
		   buttons: its label above and its reason under it are seen too. */
		scroll-padding-block: 8rem 7rem;
		/* None while closed: the panel waits right under the screen, and its shadow would show all along
		   the bottom edge of every page that has one. */
		box-shadow: 0 -4px 20px rgba(0, 0, 0, 0);
		border-top-left-radius: var(--border-top-radius);
		border-top-right-radius: var(--border-top-radius);
		z-index: 9999;
		background: var(--color-background);
		outline: none;
		pointer-events: none;
		transform: translateY(100%);
		transition: transform 300ms, box-shadow 300ms;
	}
	@media (prefers-reduced-motion: reduce) {
		.overlay,
		.drawer {
			transition: none;
		}
	}
	.drawer.visible {
		pointer-events: auto;
		box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.15);
		transform: translateY(0);
	}
	/* The space at both ends, and not a padding: what is `sticky` would be held that much away
	   from the edge, and the fields would show above the title and under the last buttons. */
	.drawer::before,
	.drawer::after {
		content: '';
		display: block;
		height: 1rem;
	}
	.drawer :global([data-drawer-end]) {
		position: sticky;
		bottom: 0;
		z-index: 10;
		margin: 0 -1rem -1rem;
		padding: 0.75rem 1rem 1rem;
		border-top: 1px solid var(--color-border-card);
		background: var(--color-background);
	}
</style>
