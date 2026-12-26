// @vitest-environment node
/**
 * An address of Admin or of the staff app that no page answers. Without a page of the app
 * to refuse it, SvelteKit shows the last error page, the one without a menu.
 */
import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import * as admin from '../../../src/routes/(admin)/admin/[...path]/+page.server';
import * as staff from '../../../src/routes/(staff)/staff/[...path]/+page.server';

/** What the page answers, thrown or not. */
async function answer(load: (event: never) => unknown): Promise<unknown> {
	try {
		return await load({} as never);
	} catch (thrown) {
		return thrown;
	}
}

describe('an address that no page answers', () => {
	it.each([['Admin', admin.load], ['the staff app', staff.load]])('is not found, inside %s', async (_, load) => {
		expect(isHttpError(await answer(load), 404)).toBe(true);
	});
});
