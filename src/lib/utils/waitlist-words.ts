import type { ServiceKind } from './event-time.ts';

export const mealName = (kind: ServiceKind, lang: 'fr' | 'en'): string =>
	lang === 'fr' ? (kind === 'lunch' ? 'Déjeuner' : 'Dîner') : kind === 'lunch' ? 'Lunch' : 'Dinner';

/**
 * What a message to someone who waits says of the places, by how many are free as it leaves
 * (null: no limit). An Admin may write although none is: the message says that too. Short, since
 * a text takes both languages.
 */
export function freedWords(free: number | null): { fr: string; en: string } {
	if (free === null) {
		return {
			fr: 'Des places sont libres. Elles sont aux premiers qui réservent.',
			en: 'Places are free. First to book gets them.'
		};
	}
	if (free <= 0) {
		return {
			fr: 'Complet pour le moment. Une place libérée est au premier qui réserve.',
			en: 'Full for now. If a place frees up, first to book gets it.'
		};
	}
	if (free === 1) {
		return {
			fr: 'Une place s’est libérée. Elle est au premier qui réserve.',
			en: 'A place is free. First to book gets it.'
		};
	}
	return {
		fr: `${free} places se sont libérées. Elles sont aux premiers qui réservent.`,
		en: `${free} places are free. First to book gets them.`
	};
}

/**
 * Who is told of the free places: in the order of the list, each one whose request still fits in
 * what those before leave. A request too large for them does not stop the next ones.
 */
export function whoFits<T extends { quantity: number }>(waiting: T[], free: number | null): T[] {
	let left = free ?? Infinity;
	return waiting.filter(({ quantity }) => {
		if (quantity > left) return false;
		left -= quantity;
		return true;
	});
}
