/** Why an Event with Reservations stays: said by the list before the click, and by the server after. */
export function cannotDeleteEvent(reservations: number): string {
	const counted = `${reservations} ${reservations > 1 ? 'réservations' : 'réservation'}`;
	return `Cet événement a ${counted} et ne peut pas être supprimé. Passez-le en brouillon pour le retirer du site.`;
}
