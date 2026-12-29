<!-- A tab with a saved photo: its button asks before the photo goes. -->
<script lang="ts">
	import DeletePhoto from '../../src/routes/(admin)/admin/events/[id]/DeletePhoto.svelte';

	let deletion: DeletePhoto;
	let answers = $state<boolean[]>([]);
</script>

<button type="button" onclick={async () => answers.push(await deletion.ask('photo-1'))}>Retirer</button>
<output>{answers.join(' ')}</output>
<DeletePhoto bind:this={deletion} form={undefined} />
