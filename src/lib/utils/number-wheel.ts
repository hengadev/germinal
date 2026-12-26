/**
 * The wheel changes the number of a number field that has the cursor. Taking the cursor out
 * first lets the page scroll instead, and leaves the number as it is.
 */
export function releaseNumberField(event: WheelEvent): void {
	const field = event.target;
	if (field instanceof HTMLInputElement && field.type === 'number' && field === document.activeElement) field.blur();
}
