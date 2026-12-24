// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hasDayUnderWay = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/services/staff-portal.ts', () => ({ hasDayUnderWay }));

import { launchScreenFor } from '../../../src/lib/server/launch-screen';

const user = { id: 'user-1', email: 'staff@example.com', role: 'staff' };

describe('launchScreenFor', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		hasDayUnderWay.mockResolvedValue(false);
	});

	it('gives the page the app opens on its launch screen, with the app\'s own name', async () => {
		const admin = await launchScreenFor('admin', user, false);
		const staff = await launchScreenFor('staff', user, false);

		expect(admin?.label).toMatch(/^M[\d. -]+/);
		expect(staff?.label).toMatch(/^M[\d. -]+/);
		expect(admin?.label).not.toBe(staff?.label);
		expect(hasDayUnderWay).toHaveBeenCalledWith(user);
	});

	it('gives none to a later navigation, without reading the Days', async () => {
		expect(await launchScreenFor('admin', user, true)).toBeNull();
		expect(hasDayUnderWay).not.toHaveBeenCalled();
	});

	it('gives none during a Day of one of the user\'s Events', async () => {
		hasDayUnderWay.mockResolvedValue(true);
		expect(await launchScreenFor('staff', user, false)).toBeNull();
	});

	it('gives none when the Days cannot be read', async () => {
		hasDayUnderWay.mockRejectedValue(new Error('database down'));
		expect(await launchScreenFor('admin', user, false)).toBeNull();
	});
});
