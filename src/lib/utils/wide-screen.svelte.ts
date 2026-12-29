/**
 * Whether the screen is as wide as a computer's (`lg`), for what must be on the page once only:
 * a form that opens under a row, or under its card. Table or cards are otherwise chosen by CSS.
 *
 * Unknown on the server, where both are drawn and CSS shows one: nothing jumps once the page
 * is awake. Where nothing can tell, the computer's.
 */
export function wideScreen() {
	let wide = $state<boolean>();

	$effect(() => {
		const query = window.matchMedia?.('(min-width: 1024px)');
		if (!query) {
			wide = true;
			return;
		}
		const read = () => (wide = query.matches);
		read();
		query.addEventListener?.('change', read);
		return () => query.removeEventListener?.('change', read);
	});

	return {
		get current() {
			return wide;
		}
	};
}
