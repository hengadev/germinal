/**
 * Who reads the allergies, said under the box that asks for them. They are health data: the
 * sentence names the roles that hold the permission today, never a list written once.
 */
export function dietaryAudience(roleNames: string[]): string {
	const names = [...roleNames].sort((a, b) => a.localeCompare(b, 'fr'));
	const erased = 'et sont effacées 30 jours après la séance.';
	if (names.length === 0) return `Les réponses ne sont visibles que des administrateurs ${erased}`;
	const roles = `${names.length === 1 ? 'du rôle' : 'des rôles'} ${new Intl.ListFormat('fr-FR').format(names)}`;
	return `Les réponses sont visibles des administrateurs et ${roles}, ${erased}`;
}
