/**
 * A page asked for in the Staff app, whose answer is waited for before SvelteKit is told
 * (`pages.ts`): to SvelteKit, nothing is changing yet.
 */
export const pageAsked = $state({ waiting: false });
