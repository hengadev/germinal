<script lang="ts">
    /** The count of a page of the menu. Null: it could not be read, which is not zero. */
    let { count, class: look, label }: { count: number | null; class: string; label?: string } = $props();
</script>

{#if count === null}
    <span class="rounded-full bg-red-600 text-white font-semibold text-center {look}">
        <span aria-hidden="true">?</span>
        <span class="sr-only">nombre inconnu</span>
    </span>
{:else if count > 0}
    <span class="rounded-full bg-red-600 text-white font-semibold text-center {look}" aria-label={label}>{count}</span>
{/if}
