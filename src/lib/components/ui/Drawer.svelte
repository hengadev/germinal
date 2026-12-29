<script lang="ts">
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
	/** Pulled down from its top, it closes; from lower, it goes back up. */
	let fromTop = true;

	const onSwipe = (direction: 'top' | 'bottom') => {
		if (direction === 'bottom' && fromTop) isOpen = false;
	};

	const closeSwipeAction = createVerticalSwipeHandler(onSwipe);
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
	ontouchstart={() => (fromTop = (drawerEl?.scrollTop ?? 0) <= 0)}
	use:closeSwipeAction.action
	role="dialog"
	aria-label={label}
	aria-modal={isOpen}
	aria-hidden={!isOpen}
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
		--border-top-radius: 1rem;
		position: fixed;
		bottom: 0;
		left: 0;
		width: 100%;
		max-height: 90vh;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 1rem;
		box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.15);
		border-top-left-radius: var(--border-top-radius);
		border-top-right-radius: var(--border-top-radius);
		z-index: 9999;
		background: var(--color-background);
		outline: none;
		pointer-events: none;
		transform: translateY(100%);
		transition: transform 300ms;
	}
	.drawer.visible {
		pointer-events: auto;
		transform: translateY(0);
	}
</style>
