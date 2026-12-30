/**
 * The Staff Permission catalogue — the single closed list in code from which
 * every Staff issue reads permissions (issue 013). Importable from client
 * and server: no server-only imports here.
 */

export const STAFF_PERMISSIONS = [
	'tasks',
	'guest_list',
	'scan_check_in',
	'manual_check_in',
	'dietary',
	'contact',
	'settle_balance',
	'correct_mistake',
	'move',
	'walk_in',
	'comp',
	'cancel_refund',
	'change_party',
	'close_bookings',
	'invite',
] as const;

export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

export const STAFF_PERMISSION_LABELS_FR: Record<StaffPermission, string> = {
	tasks: 'Tâches',
	guest_list: 'Liste des clients',
	scan_check_in: 'Arrivée par scan',
	manual_check_in: 'Arrivée à la main',
	dietary: 'Régimes alimentaires',
	contact: 'Coordonnées',
	settle_balance: 'Marquer un solde réglé',
	correct_mistake: 'Corriger une erreur',
	move: 'Déplacer',
	walk_in: 'Walk-in',
	comp: 'Invité déjà sur place (offert)',
	cancel_refund: 'Annuler et rembourser',
	change_party: 'Modifier le nombre de personnes',
	close_bookings: 'Fermer aux réservations',
	invite: 'Nouvelle invitation (offerte)',
};

/**
 * What each one allows, in everyday words. A line describes what the Staff app
 * lets its holder do, so it changes with the action that asks for the permission.
 */
export const STAFF_PERMISSION_LINES_FR: Record<StaffPermission, string> = {
	tasks: 'Voir les tâches confiées à la personne et noter leur avancement.',
	guest_list: 'Voir les clients du jour : nom, nombre de personnes, séance et reste à régler.',
	scan_check_in: 'Noter une arrivée en scannant le billet.',
	manual_check_in: 'Noter une arrivée sans billet, en cherchant le nom dans la liste.',
	dietary: 'Voir les régimes et les allergies du jour, avec le nom et le nombre de personnes.',
	contact: 'Voir le téléphone des clients et les appeler, les chercher par téléphone ou par email.',
	settle_balance: 'Noter qu’un solde est réglé sur place, ou le prélever sur une carte cadeau.',
	correct_mistake:
		'Annuler une arrivée ou un solde marqué réglé, retirer un walk-in ou une invitation ajoutés par un collègue.',
	move: 'Changer une réservation de séance, dans le même service. Le client reçoit un email.',
	walk_in: 'Ajouter un client venu sans réservation : il entre aussitôt et paie tout sur place.',
	comp: 'Offrir une place à un invité déjà sur place : il entre aussitôt, sans payer et sans billet.',
	cancel_refund:
		'Annuler une réservation ou la rembourser, en tout ou en partie : de l’argent sort et revient au client.',
	change_party:
		'Changer le nombre de personnes d’une réservation. Les personnes ajoutées paient sur place.',
	close_bookings: 'Arrêter les réservations en ligne d’une séance du jour, et les rouvrir.',
	invite: 'Envoyer à l’avance une invitation offerte pour une séance à venir, avec son billet par email.',
};

/** How the permissions are laid out wherever they are ticked. */
export const STAFF_PERMISSION_GROUPS: ReadonlyArray<{
	name: string;
	permissions: readonly StaffPermission[];
}> = [
	{
		name: 'Accueil',
		permissions: ['guest_list', 'scan_check_in', 'manual_check_in', 'correct_mistake', 'contact'],
	},
	{
		name: 'Réservations',
		permissions: ['move', 'change_party', 'walk_in', 'comp', 'invite', 'close_bookings'],
	},
	{ name: 'Argent', permissions: ['settle_balance', 'cancel_refund'] },
	{ name: 'Cuisine et tâches', permissions: ['dietary', 'tasks'] },
];

/**
 * Permissions that act on parties: ticking any of them implies the guest
 * list (the picker ticks it client-side; the server enforces the same
 * closure in withImpliedPermissions).
 */
export const ACTS_ON_PARTIES_PERMISSIONS: ReadonlySet<StaffPermission> = new Set([
	'scan_check_in',
	'manual_check_in',
	'settle_balance',
	'move',
	'walk_in',
	'comp',
	'cancel_refund',
	'change_party',
]);

/**
 * Add the permissions a set implies: every permission that acts on parties
 * also grants the guest list.
 */
export function withImpliedPermissions(perms: Iterable<StaffPermission>): StaffPermission[] {
	const set = new Set<StaffPermission>(perms);
	if ([...ACTS_ON_PARTIES_PERMISSIONS].some((p) => set.has(p))) set.add('guest_list');
	return STAFF_PERMISSIONS.filter((p) => set.has(p));
}

/** The ticked permissions that keep `permission` ticked whatever is done with its own box. */
export function neededFor(
	permission: StaffPermission,
	ticked: Iterable<StaffPermission>
): StaffPermission[] {
	if (permission !== 'guest_list') return [];
	const set = new Set(ticked);
	return STAFF_PERMISSIONS.filter((p) => set.has(p) && ACTS_ON_PARTIES_PERMISSIONS.has(p));
}

export function isStaffPermission(value: unknown): value is StaffPermission {
	return typeof value === 'string' && (STAFF_PERMISSIONS as readonly string[]).includes(value);
}

/**
 * The six starting Staff Roles (a fresh database is seeded with them).
 * Used by the integration tests; the SQL migration carries its own copy.
 */
export const STARTING_STAFF_ROLES: ReadonlyArray<{
	name: string;
	permissions: StaffPermission[];
}> = [
	{
		name: 'Responsable',
		permissions: withImpliedPermissions(
			// comp, cancel_refund, close_bookings (039, 041), invite
			// (040) and change_party (048) stay out of every starting
			// Staff Role: only an Admin grants them.
			STAFF_PERMISSIONS.filter(
				(p) =>
					p !== 'comp' &&
					p !== 'cancel_refund' &&
					p !== 'change_party' &&
					p !== 'close_bookings' &&
					p !== 'invite'
			)
		),
	},
	{
		name: 'Porte',
		permissions: withImpliedPermissions(['tasks', 'scan_check_in', 'manual_check_in', 'move', 'walk_in']),
	},
	{ name: 'Salle', permissions: withImpliedPermissions(['tasks', 'settle_balance']) },
	{ name: 'Cuisine', permissions: ['tasks', 'dietary'] },
	{ name: 'Bar', permissions: ['tasks'] },
	{ name: 'Photographe', permissions: ['tasks'] },
];
