import { describe, expect, it } from 'vitest';
import { dietaryAudience } from '../../../src/lib/utils/dietary-audience';

const erased = 'et sont effacées 30 jours après la séance.';

describe('who reads the allergies', () => {
	it.each([
		[[], `Les réponses ne sont visibles que des administrateurs ${erased}`],
		[['Cuisine'], `Les réponses sont visibles des administrateurs et du rôle Cuisine, ${erased}`],
		[['Responsable', 'Cuisine'], `Les réponses sont visibles des administrateurs et des rôles Cuisine et Responsable, ${erased}`],
		[['Salle', 'Cuisine', 'Responsable'], `Les réponses sont visibles des administrateurs et des rôles Cuisine, Responsable et Salle, ${erased}`],
	])('%j', (roles, sentence) => {
		expect(dietaryAudience(roles)).toBe(sentence);
	});
});
