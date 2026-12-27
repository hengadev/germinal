<script lang="ts">
    import { onMount, type Snippet } from "svelte";
    import { eraseCopyOver } from "#lib/staff/offline/snapshot-store.ts";

    let { children }: { children: Snippet } = $props();

    // The Staff app opens here once the session has ended, often after the Day has.
    onMount(() => void eraseCopyOver());
</script>

<div class="back-office contents">
    {@render children()}
</div>
