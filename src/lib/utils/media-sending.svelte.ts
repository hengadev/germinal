/**
 * Whether a photo or a video is on its way (`MediaUpload`): the button that saves waits, and
 * leaving the page asks first.
 */
let onTheWay = $state(0);

export const mediaSending = {
	get busy() {
		return onTheWay > 0;
	},
};

/** Counts one field that is sending, until what it returns is called. */
export function holdSending(): () => void {
	onTheWay++;
	return () => void onTheWay--;
}
