// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ PUBLIC_URL: '' }));
vi.mock('../../../src/lib/server/env', () => ({ env }));

import { adminLink, staffLink } from '../../../src/lib/server/app-urls';

describe('links to the two apps, from outside them', () => {
	it.each([
		['production', 'https://germinalstudio.co', 'https://staff.germinalstudio.co', 'https://admin.germinalstudio.co'],
		['staging', 'https://staging.germinalstudio.co', 'https://staff-staging.germinalstudio.co', 'https://admin-staging.germinalstudio.co'],
		['the demo, one address for the three sites', 'https://germinal.henga.dev', 'https://germinal.henga.dev', 'https://germinal.henga.dev'],
		['localhost, the same', 'http://localhost:5173', 'http://localhost:5173', 'http://localhost:5173'],
		['an address written with its final slash', 'http://localhost:5173/', 'http://localhost:5173', 'http://localhost:5173'],
	])('gives the address of each app: %s', (_where, publicUrl, staffApp, adminApp) => {
		env.PUBLIC_URL = publicUrl;
		expect(staffLink('/staff')).toBe(`${staffApp}/staff`);
		expect(staffLink()).toBe(staffApp);
		expect(adminLink('/admin')).toBe(`${adminApp}/admin`);
		expect(adminLink()).toBe(adminApp);
	});
});
