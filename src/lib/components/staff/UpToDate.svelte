<script lang="ts">
	/**
	 * How old the figures on screen are. It is the time when the server read them: what does
	 * not reach the phone does not move it. Its place keeps the same size, whatever the hour.
	 */
	import { settleTimeLabel } from './arrivees/helpers.ts';

	let { at, timeZone }: { at: string; timeZone: string } = $props();
</script>

<p class="h-4 w-32 shrink-0 text-xs leading-4 whitespace-nowrap text-foreground-alt tabular-nums">
	À jour à {settleTimeLabel(new Date(at), timeZone)}
</p>
