<!-- A list of the tests: a search and a menu that the server answers, and a menu filtered in the page. -->
<script lang="ts">
	import { listAddress } from '#lib/utils/list-address.svelte.ts';

	const list = listAddress({ typed: ['search'], inPage: ['tab'] });
</script>

<input aria-label="Recherche" bind:value={list.typed.search} />
<button type="button" onclick={() => list.choose({ status: 'lost' })}>Perdues</button>
<button type="button" onclick={() => list.choose({ tab: 'staff' })}>Staff</button>
<button type="button" onclick={() => list.clear('status')}>Tout</button>
<p data-testid="tab">{list.get('tab')}</p>
