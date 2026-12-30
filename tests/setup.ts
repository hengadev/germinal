import '@testing-library/jest-dom';
import { cleanup } from '@testing-library/svelte';
import { vi, beforeEach, afterEach } from 'vitest';

beforeEach(() => {
	cleanup();
	// What a test saved on the device (the side menu, the cookie choice) is not the next test's.
	if (typeof localStorage !== 'undefined') localStorage.clear();
});

afterEach(() => {
	vi.clearAllMocks();
});

// jsdom lays nothing out and has no observer of sizes: the bars that stick to the bottom of a
// page are drawn all the same. A test about them brings its own.
globalThis.ResizeObserver ??= class {
	observe() {}
	unobserve() {}
	disconnect() {}
};
