import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	// So that a test can read a figure where the Admin does: on the page, drawn as the server draws it.
	plugins: [svelte()],
	test: {
		// Never call DeepL or send email through Brevo from tests, whatever the
		// developer's .env holds (dotenv does not override a variable already set).
		env: { DEEPL_API_KEY: '', BREVO_API_KEY: '' },
		globals: true,
		// Integration tests hit a real database — no jsdom needed
		environment: 'node',
		setupFiles: [],
		include: ['tests/integration/**/*.test.ts'],
		exclude: [
			'tests/e2e/**',
			'node_modules/**',
			'.svelte-kit/**',
			'.opencode/**',
			'.claude/**',
		],
		// All integration tests share the same test database;
		// running files in parallel causes TRUNCATE deadlocks.
		fileParallelism: false,
	},
	// #lib resolves through package.json "imports" (SvelteKit 3).
});
