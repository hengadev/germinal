/** What is typed for a promo code that takes a share off: a whole number, never a cut one. */
export function readPercent(text: string): { percent: number } | { error: string } {
	const written = /^(\d+)(?:\s*%)?$/.exec(text.trim());
	if (!written) return { error: 'Écrivez un pourcentage entier, par exemple 15.' };
	const percent = Number(written[1]);
	if (percent < 1 || percent > 100) return { error: 'Le pourcentage va de 1 à 100.' };
	return { percent };
}
