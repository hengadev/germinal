<script lang="ts">
	/**
	 * The Staff Permissions to tick, in their groups, for a Staff Role or for one person on one
	 * Event. It shows what the server will save: a permission that another one needs is ticked and
	 * locked. A locked box is not posted by a form, and the server adds it back.
	 */
	import {
		STAFF_PERMISSION_GROUPS,
		STAFF_PERMISSION_LABELS_FR,
		STAFF_PERMISSION_LINES_FR,
		ACTS_ON_PARTIES_PERMISSIONS,
		isStaffPermission,
		neededFor,
		withImpliedPermissions,
		type StaffPermission,
	} from '#lib/staff/permissions.ts';

	let {
		chosen = $bindable(),
		name,
	}: {
		/** What was ticked by hand, without what it implies. */
		chosen: string[];
		/** The name of the boxes, in a form. */
		name?: string;
	} = $props();

	const uid = $props.id();
	const shown = $derived(withImpliedPermissions(chosen.filter(isStaffPermission)));

	const why = (permissions: Iterable<StaffPermission>) =>
		`Nécessaire pour : ${[...permissions].map((p) => STAFF_PERMISSION_LABELS_FR[p]).join(', ')}`;
	/** The longest the reason can get: its room is kept, so that nothing below moves. */
	const longest = why(ACTS_ON_PARTIES_PERMISSIONS);

	function tick(permission: StaffPermission, ticked: boolean) {
		chosen = ticked ? [...chosen, permission] : chosen.filter((p) => p !== permission);
	}
</script>

<div class="space-y-4">
	{#each STAFF_PERMISSION_GROUPS as group (group.name)}
		<fieldset class="min-w-0">
			<legend class="text-sm font-semibold text-foreground">{group.name}</legend>
			<div class="grid grid-cols-1 gap-x-6 md:grid-cols-2">
				{#each group.permissions as permission (permission)}
					{@const needers = neededFor(permission, shown)}
					{@const id = `${uid}-${permission}`}
					<label class="flex min-h-11 min-w-0 items-start gap-3 py-2 text-sm">
						<input
							type="checkbox"
							class="mt-0.5 h-4 w-4 shrink-0"
							{name}
							value={permission}
							checked={shown.includes(permission)}
							disabled={needers.length > 0}
							aria-labelledby="{id}-name"
							aria-describedby="{id}-line{needers.length > 0 ? ` ${id}-why` : ''}"
							onchange={(event) => tick(permission, event.currentTarget.checked)}
						/>
						<span class="min-w-0 break-words">
							<span id="{id}-name" class="block font-medium text-foreground">{STAFF_PERMISSION_LABELS_FR[permission]}</span>
							<span id="{id}-line" class="block text-foreground-alt">{STAFF_PERMISSION_LINES_FR[permission]}</span>
							{#if permission === 'guest_list'}
								<span class="grid">
									<span class="invisible [grid-area:1/1]" aria-hidden="true">{longest}</span>
									{#if needers.length > 0}
										<span id="{id}-why" class="text-foreground [grid-area:1/1]">{why(needers)}</span>
									{/if}
								</span>
							{/if}
						</span>
					</label>
				{/each}
			</div>
		</fieldset>
	{/each}
</div>
