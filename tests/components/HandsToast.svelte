<!-- Hands the toasts of the layout to the test, which asks for them itself. -->
<script lang="ts">
	import { getToastContext, type ToastState } from '#lib/components/toast/state.svelte.ts';

	let { give }: { give: (toast: ToastState) => void } = $props();

	// svelte-ignore state_referenced_locally
	give(getToastContext());
</script>
