/**
 * État partagé du formulaire walk-in / invitation (issue 038) : le menu ⋮ du
 * layout ouvre une feuille de la page. `kind` null = fermée.
 */
export const spotForm = $state({ kind: null as 'walk_in' | 'comp' | null });

/** Ouvre la feuille sur un walk-in ou une invitation offerte. */
export function openSpotForm(kind: 'walk_in' | 'comp'): void {
	spotForm.kind = kind;
}

export function closeSpotForm(): void {
	spotForm.kind = null;
}
