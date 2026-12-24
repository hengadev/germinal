/**
 * The launch screen plays once per opening of the app. The Admin and Staff
 * layouts call this when they mount: the app has opened in this session,
 * with or without its launch screen (none after signing in, none during a
 * Day of an Event). The script in app.html reads the mark on every page load
 * and hides the launch screen once it is there (the `no-launch` class).
 */
export function markAppOpened(): void {
	try {
		sessionStorage.setItem('launched', '1');
	} catch {
		// No storage: app.html hides the launch screen on every load.
	}
}
