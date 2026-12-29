/**
 * Whether a photo or a video is on its way (`MediaUpload`): the button that saves waits, and
 * leaving the page asks first.
 */
const onTheWay = $state({ photo: 0, video: 0 });

export const mediaSending = {
	get busy() {
		return onTheWay.photo + onTheWay.video > 0;
	},
	/** What the button that saves says meanwhile. */
	get doing() {
		return onTheWay.photo === 0 && onTheWay.video > 0 ? 'Envoi de la vidéo…' : 'Envoi de la photo…';
	},
};

/** Counts one field that is sending, until what it returns is called. */
export function holdSending(kind: 'photo' | 'video'): () => void {
	onTheWay[kind]++;
	return () => void onTheWay[kind]--;
}
