/**
 * État partagé de la feuille « Nouvelle réservation » (issue 040) : le menu ⋮
 * du layout ouvre une feuille de la page. Ouverte = true, fermée = false.
 */
export const inviteForm = $state({ open: false });

export function openInviteForm(): void {
	inviteForm.open = true;
}

export function closeInviteForm(): void {
	inviteForm.open = false;
}
