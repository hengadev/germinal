/**
 * What an error page has to say, and for which of the three sites: worked out from the
 * status and the address alone, since the page's own data is what could not be loaded.
 */
import { describe, expect, it } from 'vitest';
import { appAt, pageTrouble } from '#lib/page-error.ts';
import { isAdminDomain, isStaffDomain } from '#lib/server/hostname.ts';

describe('what went wrong', () => {
	it.each([
		[404, 'missing'],
		[403, 'refused'],
		[401, 'signedOut'],
		[500, 'broken'],
		[503, 'broken'],
	])('a %i is « %s »', (status, trouble) => {
		expect(pageTrouble(status, true)).toBe(trouble);
	});

	it('without a network, a failure is the network’s', () => {
		expect(pageTrouble(500, false)).toBe('offline');
	});

	it.each([[404, 'missing'], [403, 'refused'], [401, 'signedOut']])('without a network, a %i the server has already given stays', (status, trouble) => {
		expect(pageTrouble(status, false)).toBe(trouble);
	});
});

describe('the site an address belongs to', () => {
	const at = (address: string) => appAt(new URL(address));

	it('each app has its own address, whatever the path', () => {
		for (const path of ['', '/admin/nulle-part', '/staff', '/login', '/events/x']) {
			expect(at(`https://admin.germinalstudio.co${path}`)).toBe('admin');
			expect(at(`https://admin-staging.germinalstudio.co${path}`)).toBe('admin');
			expect(at(`https://staff.germinalstudio.co${path}`)).toBe('staff');
			expect(at(`https://staff-staging.germinalstudio.co${path}`)).toBe('staff');
		}
	});

	it('the public site never passes for the Admin, whose paths are closed there', () => {
		for (const host of ['germinalstudio.co', 'www.germinalstudio.co', 'staging.germinalstudio.co', 'administration.example'])
			for (const path of ['', '/admin', '/admin/events', '/staff', '/login', '/events/x']) expect(at(`https://${host}${path}`)).toBeNull();
	});

	it('where one address serves all three, the path tells them apart', () => {
		for (const host of ['http://localhost:5173', 'http://localhost.salle.localhost:5173', 'http://127.0.0.1:5173', 'https://germinal.henga.dev']) {
			expect(at(`${host}/admin`)).toBe('admin');
			expect(at(`${host}/admin/events/x`)).toBe('admin');
			expect(at(`${host}/login`)).toBe('admin');
			expect(at(`${host}/staff`)).toBe('staff');
			expect(at(`${host}/staff/taches`)).toBe('staff');
			for (const path of ['/', '/events/x', '/administration', '/staffing', '/events/admin']) expect(at(host + path)).toBeNull();
		}
	});

	it('agrees with the server on the addresses of production and staging', () => {
		for (const host of ['admin', 'admin-staging', 'staff', 'staff-staging', 'staging', 'www'].map((name) => `${name}.germinalstudio.co`)) {
			expect(at(`https://${host}`) === 'admin').toBe(isAdminDomain(host));
			expect(at(`https://${host}`) === 'staff').toBe(isStaffDomain(host));
		}
	});
});
