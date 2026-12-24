/**
 * The startup images of the installed Admin and Staff apps on iPhone and
 * iPad. An installed web app there opens on a blank screen until its first
 * page arrives, one or two seconds; a native app shows its logo from the
 * first instant. With a startup image, so does this one: the image is a
 * picture of the launch screen (LaunchScreen.svelte), which then takes over
 * in the same place, so the logo never appears to change.
 *
 * iOS takes an image only if it is exactly the size of the screen, hence one
 * per size (startup-devices.json) and per app, made by
 * docs/brand/logo-explorations/src/startup-images.mjs into static/splash/.
 * It reads these links when the app is added to the Home Screen: an app
 * already installed keeps what it had until it is removed and added again.
 */
import DEVICES from './startup-devices.json';

export interface StartupImage {
	/** Where the image is served. */
	href: string;
	/** The screen it is for. */
	media: string;
}

/** The images of one app, one per screen size and orientation. */
export function startupImages(app: 'admin' | 'staff'): StartupImage[] {
	const images: StartupImage[] = [];
	for (const { width, height, scale, landscape } of DEVICES) {
		// device-width and device-height keep the portrait values in both orientations.
		const screen = `screen and (device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale})`;
		images.push({
			href: `/splash/${app}-${width * scale}x${height * scale}.png`,
			media: `${screen} and (orientation: portrait)`
		});
		if (landscape) {
			images.push({
				href: `/splash/${app}-${height * scale}x${width * scale}.png`,
				media: `${screen} and (orientation: landscape)`
			});
		}
	}
	return images;
}

/** The same, as the `<link>` elements of a page's head. */
export function startupImageLinks(app: 'admin' | 'staff'): string {
	return startupImages(app)
		.map(({ href, media }) => `<link rel="apple-touch-startup-image" media="${media}" href="${href}" />`)
		.join('\n\t\t');
}
