<script lang="ts">
	/** « 3 en attente », next to a Seating: opens the Waitlist on that one. */
	import { waitingFr } from '#lib/utils/waitlist-line.ts';

	let { seatingId, waiting }: { seatingId: string; waiting: number } = $props();
</script>

<a
	href="/admin/waitlist?session={seatingId}"
	class="inline-flex items-center min-h-11 lg:min-h-0 whitespace-nowrap font-medium text-foreground underline underline-offset-2"
>
	{waitingFr(waiting)}
</a>
