// The own width and height of an image or a video, for a layout that
// depends on its orientation or proportions. Set on the element that holds
// the image, not on the image itself: on an <img>, Svelte's server render
// adds inline load handlers, which the site's Content Security Policy
// refuses. A cached image may have loaded before the page came alive: the
// size is read at once when it is already known, then again on load.
export function naturalSize(holder: HTMLElement, report: (width: number, height: number) => void) {
	const node = holder.querySelector<HTMLImageElement | HTMLVideoElement>('img, video');
	if (!node) return {};
	const read = () => {
		const width = node instanceof HTMLVideoElement ? node.videoWidth : node.naturalWidth;
		const height = node instanceof HTMLVideoElement ? node.videoHeight : node.naturalHeight;
		if (width && height) report(width, height);
	};
	const event = node instanceof HTMLVideoElement ? 'loadedmetadata' : 'load';
	read();
	node.addEventListener(event, read);
	return {
		destroy() {
			node.removeEventListener(event, read);
		},
	};
}
