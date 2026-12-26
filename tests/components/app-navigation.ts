/** Stands in for SvelteKit's `$app/navigation` in the component tests, which can read what was asked of it. */
import { vi } from 'vitest';

export const refreshAll = vi.fn(async () => {});
export const goto = vi.fn(async () => {});
