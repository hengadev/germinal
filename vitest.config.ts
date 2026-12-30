import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
	plugins: [svelte({ hot: !process.env.VITEST })],
	test: {
		// Never call DeepL from tests, whatever the developer's .env holds
		// (dotenv does not override a variable that is already set).
		env: { DEEPL_API_KEY: '' },
		globals: true,
		environment: 'jsdom',
		setupFiles: ['./tests/setup.ts'],
		// `.claude/**` covers git worktrees the Claude Code harness sometimes
		// creates inside the repo (e.g. .claude/worktrees/<issue>/) — without
		// this, vitest's default include glob picks up that worktree's own
		// tests/ directory too, double-running (and double-counting failures
		// from) the whole suite.
		exclude: ['tests/e2e/**', 'tests/integration/**', 'node_modules/**', '.svelte-kit/**', '.opencode/**', '.claude/**'],
		// Integration tests need a real database and run through their own
		// config (`pnpm test:integration`, vitest.integration.config.ts) where
		// they share a single germinal_test database — parallel file execution
		// causes TRUNCATE races.  Unit tests are fast enough that sequential
		// execution is not a meaningful slowdown.
		fileParallelism: false,
		// Some tests draw the whole event editor and use it: 3 s on a computer, more
		// than the 5 s given by default on the machines of GitHub.
		testTimeout: 20_000,

		projects: [
			{ extends: true, test: { name: 'unit', exclude: ['tests/components/**'] } },
			{
				// Tests that draw a component and use it. They need Svelte's build for
				// the browser: in the one the unit tests load, nothing can be drawn and
				// effects never run. Kept apart, so that server code is still tested
				// with the packages a server loads.
				extends: true,
				resolve: {
					conditions: ['browser'],
					alias: {
						'$app/forms': fileURLToPath(new URL('./tests/components/app-forms.ts', import.meta.url)),
						// Before `$app/env`, which would take its place.
						'$app/env/public': fileURLToPath(new URL('./tests/components/app-env-public.ts', import.meta.url)),
						'$app/env': fileURLToPath(new URL('./tests/components/app-env.ts', import.meta.url)),
						'$app/state': fileURLToPath(new URL('./tests/components/app-state.ts', import.meta.url)),
						'$app/navigation': fileURLToPath(new URL('./tests/components/app-navigation.ts', import.meta.url)),
						'virtual:pwa-register': fileURLToPath(new URL('./tests/components/pwa-register.ts', import.meta.url)),
					},
				},
				test: { name: 'components', include: ['tests/components/**/*.test.ts'] },
			},
		],

		coverage: {
			provider: 'v8',
			reporter: ['text', 'json', 'html'],
			include: ['src/**/*.{ts,tsx}'],
			exclude: [
				'node_modules/**',
				'src/**/*.d.ts',
				'src/**/*.test.ts',
				'src/**/*.spec.ts',
				'.svelte-kit/**',
				'.claude/**',
			],
		},
	},
	// #lib resolves through package.json "imports" (SvelteKit 3).
});
