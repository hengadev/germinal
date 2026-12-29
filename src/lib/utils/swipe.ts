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

export function createVerticalSwipeHandler(
	onSwipe: SwipeVerticalCallback,
	swipeTriggerValue: number = 50
) {
	let startY = 0;
	let endY = 0;

	function handleTouchStart(event: TouchEvent): void {
		// The phone may take a gesture away before its end: a tap that follows has moved nothing.
		startY = endY = event.touches[0].clientY;
	}
	function handleTouchMove(event: TouchEvent): void {
		endY = event.touches[0].clientY;
	}
	function handleTouchEnd(): void {
		if (startY - endY > swipeTriggerValue && endY > 0) onSwipe('top');
		else if (endY - startY > swipeTriggerValue) onSwipe('bottom');
		// reinitialise the value of endY so that we always catch new swipes that do not depend on previous values
		endY = 0;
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
