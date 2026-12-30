<script lang="ts">
	// « Programme » tab (issue 036): Collaborators, timings, Curator and
	// Admission Info. Saved with `updateEvent`, which only touches the
	// fields posted here.
	import { enhance } from '$app/forms';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import { tabSaving, type EditorEvent } from './editor-forms';
	import { keepEdits } from '#lib/utils/editor-refresh.ts';
	import {
		adoptLineEnglish,
		isBlankCollaborator,
		isBlankTiming,
		parseCollaborators,
		parseTimings,
		type CollaboratorLine,
		type TimingLine,
	} from '#lib/utils/programme-lines.ts';
	import type { ProgrammeValues } from '#lib/utils/event-warnings-live.ts';
	import EnglishVersion from '#lib/components/admin/EnglishVersion.svelte';

	let {
		event,
		talents,
		creditsOnly = false,
	}: {
		event: EditorEvent;
		talents: { id: string; firstName: string; lastName: string }[];
		/** A past Event: who made it, without the hours nor the conditions of entry
		 * (not posted, they are left as saved). */
		creditsOnly?: boolean;
	} = $props();

	const toast = getToastContext();

	const uid = $props.id();

	/** A line on screen; `key` keeps its row. `other`: a person or an
	 * organization that is not a Talent, named by hand. */
	type Collaborator = CollaboratorLine & { key: number; other: boolean };
	type Timing = TimingLine & { key: number };

	let nextKey = 0;
	const savedCollaborators = (): Collaborator[] =>
		parseCollaborators(event?.collaborators).map((line) => ({
			...line,
			key: nextKey++,
			other: !line.talentId && Boolean(line.name),
		}));
	const savedTimings = (): Timing[] => parseTimings(event?.timings).map((line) => ({ ...line, key: nextKey++ }));

	let collaborators = $state(savedCollaborators());
	let timings = $state(savedTimings());
	let curatorEn = $state(event?.curatorEn ?? "");
	let curatorFr = $state(event?.curatorFr ?? "");
	let admissionInfoEn = $state(event?.admissionInfoEn ?? "");
	let admissionInfoFr = $state(event?.admissionInfoFr ?? "");

	// A half-written line is saved too; one with nothing written is not.
	const writtenCollaborators = $derived(collaborators.filter((line) => !isBlankCollaborator(line)));
	const writtenTimings = $derived(timings.filter((line) => !isBlankTiming(line)));

	// The English may have been generated from the French on save: it is
	// taken back, unless edited since the save started (issue 018).
	const english = () => ({ curatorEn, admissionInfoEn });
	let sent: ReturnType<typeof english>;
	let sentCollaborators: typeof collaborators;
	let sentTimings: typeof timings;
	const save = tabSaving(toast, 'Modifications enregistrées', {
		before: () => {
			sent = english();
			sentCollaborators = $state.snapshot(writtenCollaborators);
			sentTimings = $state.snapshot(writtenTimings);
		},
		refresh: () => {
			({ curatorEn, admissionInfoEn } = keepEdits(sent, english(), {
				curatorEn: event?.curatorEn ?? '',
				admissionInfoEn: event?.admissionInfoEn ?? '',
			}));
			adoptLineEnglish(collaborators, sentCollaborators, parseCollaborators(event?.collaborators), 'roleEn');
			adoptLineEnglish(timings, sentTimings, parseTimings(event?.timings), 'labelEn');
		},
	});

	/** The select's value: a Talent, someone else, or nothing yet. */
	function choose(line: Collaborator, value: string) {
		const talent = talents.find((t) => t.id === value);
		// A Talent's name goes with the Talent: another choice does not keep it.
		if (talent || line.talentId) line.name = talent ? `${talent.firstName} ${talent.lastName}` : '';
		line.other = value === OTHER;
		line.talentId = talent ? talent.id : '';
	}

	/** Back to what is saved (a published Event's « Annuler », issue 020). */
	export function restore() {
		collaborators = savedCollaborators();
		timings = savedTimings();
		curatorFr = event?.curatorFr ?? '';
		curatorEn = event?.curatorEn ?? '';
		admissionInfoFr = event?.admissionInfoFr ?? '';
		admissionInfoEn = event?.admissionInfoEn ?? '';
	}

	/** The lines as they would be saved, for « À vérifier ». */
	export function warningValues(): ProgrammeValues {
		return { collaborators: writtenCollaborators, timings: writtenTimings };
	}

	/** Go to the field an « À vérifier » item asks for, by its line's place
	 * among the written ones. */
	export function reveal(field: string) {
		const [list, place, name] = field.split('-');
		const line = (list === 'collaborator' ? writtenCollaborators : writtenTimings)[Number(place)];
		if (!line) return;
		const part = name === 'name' && !(line as Collaborator).other ? 'talent' : name;
		document.getElementById(`${uid}-${list}-${line.key}-${part}`)?.focus();
	}

	const OTHER = 'other';
	const LINE_FIELD =
		'flex-1 min-w-40 px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm bg-background';
	const REMOVE = 'px-3 py-2 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg transition-colors cursor-pointer';
	const ADD = 'text-sm text-foreground-alt hover:text-foreground font-medium cursor-pointer';
</script>

<div class={creditsOnly ? '' : 'bg-background rounded-lg border border-border-card p-4 lg:p-8'}>
    <form method="POST" action="?/updateEvent" use:enhance={save.enhance} class="space-y-6">
        <!-- Collaborators -->
        <div>
            <p class="block text-sm font-medium text-foreground-alt mb-2">Collaborateurs</p>
            <p class="text-xs text-muted-foreground mb-3">Ajouter des talents ou partenaires collaborants</p>

            <div class="space-y-2">
                {#each collaborators as collab, i (collab.key)}
                    <div class="flex flex-wrap gap-2 items-center">
                        <select
                            id="{uid}-collaborator-{collab.key}-talent"
                            aria-label="Collaborateur {i + 1}"
                            value={collab.other ? OTHER : collab.talentId}
                            onchange={(e) => choose(collab, e.currentTarget.value)}
                            class={LINE_FIELD}
                        >
                            <option value="">Sélectionner un talent...</option>
                            {#each talents as talent (talent.id)}
                                <option value={talent.id}>{talent.firstName} {talent.lastName}</option>
                            {/each}
                            <option value={OTHER}>Autre personne ou maison…</option>
                        </select>
                        {#if collab.other}
                            <input
                                id="{uid}-collaborator-{collab.key}-name"
                                type="text"
                                bind:value={collab.name}
                                aria-label="Nom du collaborateur {i + 1}"
                                placeholder="Nom de la personne ou de la maison"
                                class={LINE_FIELD}
                            />
                        {/if}
                        <input
                            id="{uid}-collaborator-{collab.key}-role"
                            type="text"
                            bind:value={collab.role}
                            aria-label="Rôle du collaborateur {i + 1}"
                            placeholder="Rôle"
                            class={LINE_FIELD}
                        />
                        <button type="button" onclick={() => collaborators.splice(i, 1)} class={REMOVE}>Supprimer</button>
                    </div>
                {/each}

                <button
                    type="button"
                    onclick={() => collaborators.push({ key: nextKey++, other: false, talentId: '', name: '', role: '', roleEn: '' })}
                    class={ADD}
                >
                    + Ajouter un collaborateur
                </button>
            </div>

            <input type="hidden" name="collaborators" value={JSON.stringify(writtenCollaborators.map(({ talentId, name, role, roleEn }) => ({ talentId, name, role, roleEn })))} />
        </div>

        {#if !creditsOnly}
        <!-- Timings -->
        <div>
            <p class="block text-sm font-medium text-foreground-alt mb-2">Horaires de l'événement</p>
            <p class="text-xs text-muted-foreground mb-3">Les heures à annoncer : accueil, repas, musique…</p>

            <div class="space-y-2">
                {#each timings as timing, i (timing.key)}
                    <div class="flex flex-wrap gap-2">
                        <input
                            id="{uid}-timing-{timing.key}-label"
                            type="text"
                            bind:value={timing.label}
                            aria-label="Intitulé de l’horaire {i + 1}"
                            placeholder="ex: Soirée d'ouverture"
                            class={LINE_FIELD}
                        />
                        <input
                            id="{uid}-timing-{timing.key}-time"
                            type="text"
                            bind:value={timing.time}
                            aria-label="Heure de l’horaire {i + 1}"
                            placeholder="ex: 18:00 - 22:00"
                            class={LINE_FIELD}
                        />
                        <button type="button" onclick={() => timings.splice(i, 1)} class={REMOVE}>Supprimer</button>
                    </div>
                {/each}

                <button type="button" onclick={() => timings.push({ key: nextKey++, label: '', time: '', labelEn: '' })} class={ADD}>
                    + Ajouter un horaire
                </button>
            </div>

            <input type="hidden" name="timings" value={JSON.stringify(writtenTimings.map(({ label, time, labelEn }) => ({ label, time, labelEn })))} />
        </div>

        {/if}

        <!-- Event Details -->
        <div class="space-y-4">
            {#if !creditsOnly}<h2 class="text-sm font-medium text-foreground-alt">Détails supplémentaires</h2>{/if}
            <div>
                <label for="curatorFr" class="block text-sm font-medium text-foreground-alt mb-2">Imaginé par</label>
                <input id="curatorFr" name="curatorFr" type="text" bind:value={curatorFr} placeholder="ex: Jeanne Martin" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
            </div>

            {#if !creditsOnly}
            <div>
                <label for="admissionInfoFr" class="block text-sm font-medium text-foreground-alt mb-2">Conditions d'entrée</label>
                <input id="admissionInfoFr" name="admissionInfoFr" type="text" bind:value={admissionInfoFr} placeholder="ex: Gratuit, 25 €, membres seulement" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
            </div>
            {/if}

            <EnglishVersion folded={creditsOnly}>
                <div>
                    <label for="curatorEn" class="block text-sm font-medium text-foreground-alt mb-2">Imaginé par (anglais)</label>
                    <input id="curatorEn" name="curatorEn" type="text" bind:value={curatorEn} placeholder="ex: Jeanne Martin" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>

                {#if !creditsOnly}
                <div>
                    <label for="admissionInfoEn" class="block text-sm font-medium text-foreground-alt mb-2">Conditions d'entrée (anglais)</label>
                    <input id="admissionInfoEn" name="admissionInfoEn" type="text" bind:value={admissionInfoEn} placeholder="ex: Free, €25, members only" class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                </div>
                {/if}

                {#each collaborators.filter((line) => line.role.trim()) as collab (collab.key)}
                    <div>
                        <label for="{uid}-collaborator-{collab.key}-roleEn" class="block text-sm font-medium text-foreground-alt mb-2">Rôle « {collab.role.trim()} » (anglais)</label>
                        <input id="{uid}-collaborator-{collab.key}-roleEn" type="text" bind:value={collab.roleEn} class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                    </div>
                {/each}
                {#each creditsOnly ? [] : timings.filter((line) => line.label.trim()) as timing (timing.key)}
                    <div>
                        <label for="{uid}-timing-{timing.key}-labelEn" class="block text-sm font-medium text-foreground-alt mb-2">Intitulé « {timing.label.trim()} » (anglais)</label>
                        <input id="{uid}-timing-{timing.key}-labelEn" type="text" bind:value={timing.labelEn} class="w-full px-4 py-2.5 border border-border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-foreground focus:border-transparent text-sm" />
                    </div>
                {/each}
            </EnglishVersion>
        </div>

        <!-- Hidden on a Draft, which saves itself (issue 018). -->
        <div data-editor-save class="flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-border-card">
            <SendButton busy={save.busy} doing="Enregistrement…"
                class="sm:ml-auto px-6 py-3 bg-foreground text-background rounded-lg hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-foreground focus:ring-offset-2 transition-colors font-medium"
            >
                Enregistrer
            </SendButton>
        </div>
    </form>
</div>
