<!-- After the sentence of a session that has ended: in a new tab, this one holds what was typed. -->
<script lang="ts">
	import { SIGN_IN } from '#lib/utils/sending.svelte.ts';
</script>

<a href={SIGN_IN.href} target="_blank" rel="noopener" class="font-medium whitespace-nowrap underline underline-offset-2">{SIGN_IN.label}</a>
