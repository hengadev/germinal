// types
type SwipeHorizontalCallback = (direction: 'left' | 'right') => void;
type SwipeVerticalCallback = (direction: 'top' | 'bottom') => void;

// functions
export function createHorizontalSwipeHandler(
	onSwipe: SwipeHorizontalCallback,
	swipeTriggerValue: number = 50
) {
	let startX = 0;
	let endX = 0;

	function handleTouchStart(event: TouchEvent): void {
		startX = event.touches[0].clientX;
	}
	function handleTouchMove(event: TouchEvent): void {
		endX = event.touches[0].clientX;
	}
	function handleTouchEnd(): void {
		if (startX - endX > swipeTriggerValue && endX > 0) onSwipe('left');
		else if (endX - startX > swipeTriggerValue) onSwipe('right');

		endX = 0;
	}

	return {
		action: (node: HTMLElement) => {
			// 'none' lets JS own all touch handling. Click events still fire for
			// genuine taps (iOS tap recogniser uses movement delta, not touch-action).
			node.style.touchAction = 'none';
			node.addEventListener('touchstart', handleTouchStart);
			node.addEventListener('touchmove', handleTouchMove);
			node.addEventListener('touchend', handleTouchEnd);
			return {
				destroy: () => {
					node.removeEventListener('touchstart', handleTouchStart);
					node.removeEventListener('touchmove', handleTouchMove);
					node.removeEventListener('touchend', handleTouchEnd);
				}
			};
		}
	};
}

/**
 * `counts` is asked when the finger lands: whether this gesture may do anything at all.
 * What scrolls in `node` has to say so itself, with `touch-action`.
 */
export function createVerticalSwipeHandler(
	onSwipe: SwipeVerticalCallback,
	{ counts = () => true, trigger = 50 }: { counts?: (event: TouchEvent) => boolean; trigger?: number } = {}
) {
	let startY = 0;
	let endY = 0;
	let counted = false;

	function handleTouchStart(event: TouchEvent): void {
		// A second finger zooms, or landed by accident: neither of them swipes any more.
		counted = event.touches.length === 1 && counts(event);
		startY = endY = event.touches[0].clientY;
	}
	function handleTouchMove(event: TouchEvent): void {
		endY = event.touches[0].clientY;
	}
	function handleTouchEnd(): void {
		if (!counted) return;
		counted = false;
		if (startY - endY > trigger) onSwipe('top');
		else if (endY - startY > trigger) onSwipe('bottom');
	}
	/** The phone took the gesture for itself. */
	function handleTouchCancel(): void {
		counted = false;
	}

	return {
		action: (node: HTMLElement) => {
			node.addEventListener('touchstart', handleTouchStart, { passive: true });
			node.addEventListener('touchmove', handleTouchMove, { passive: true });
			node.addEventListener('touchend', handleTouchEnd);
			node.addEventListener('touchcancel', handleTouchCancel);
			return {
				destroy: () => {
					node.removeEventListener('touchstart', handleTouchStart);
					node.removeEventListener('touchmove', handleTouchMove);
					node.removeEventListener('touchend', handleTouchEnd);
					node.removeEventListener('touchcancel', handleTouchCancel);
				}
			};
		}
	};
}
