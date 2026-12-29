/**
 * État partagé de la feuille « Fermer aux réservations » (issue 039) : le
 * menu ⋮ du layout ouvre une feuille de la page. Ouverte = true, fermée = false.
 */
export const closeBookingsForm = $state({ open: false });

export function openCloseBookingsForm(): void {
	closeBookingsForm.open = true;
}

export function closeCloseBookingsForm(): void {
	closeBookingsForm.open = false;
}
