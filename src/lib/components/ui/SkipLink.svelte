<!--
	The first link of a page of Admin or Staff, seen only with the keyboard on it: past the menu,
	to the page itself.
-->
<script lang="ts">
	import { on } from 'svelte/events';

	function goToContent(event: MouseEvent) {
		// The link is not followed: the address may hold the open tab (`#tarifs`).
		event.preventDefault();
		const main = document.getElementById('contenu');
		if (!main) return;
		// For this moment only: with a lasting one, each click in the page would put the keyboard on it.
		main.tabIndex = -1;
		main.focus();
		const stops = ['blur', 'pointerdown'].map((type) =>
			on(main, type, () => {
				stops.forEach((stop) => stop());
				main.removeAttribute('tabindex');
			})
		);
	}
</script>

<a
	href="#contenu"
	onclick={goToContent}
	class="fixed top-2 left-2 z-50 -translate-y-[200%] rounded-lg bg-foreground px-4 py-3 text-sm font-medium text-background focus:translate-y-0"
>
	Aller au contenu
</a>
