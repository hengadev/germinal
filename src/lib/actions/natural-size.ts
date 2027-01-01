// The own width and height of an image or a video, for a layout that
// depends on its orientation or proportions. A cached image may fire
// `load` before the page comes alive: the size is read at once when it is
// already known, then again on load.
export function naturalSize(
	node: HTMLImageElement | HTMLVideoElement,
	report: (width: number, height: number) => void
) {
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
