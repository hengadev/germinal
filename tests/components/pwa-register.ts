/** Stands in for `virtual:pwa-register`: a test says here that a new version has taken over. */
import { vi } from 'vitest';

export const registerSW = vi.fn((_options?: { immediate?: boolean; onNeedReload?: () => void }) => async () => {});

export function publishNewVersion() {
	registerSW.mock.lastCall?.[0]?.onNeedReload?.();
}
