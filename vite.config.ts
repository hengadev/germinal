import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { withPwa } from '@vite-pwa/sveltekit';
import { doorPage } from './scripts/door-page.ts';

// Only a production build (`vite build`) drops the dev allowances below.
// Keying them on NODE_ENV broke local dev: the running dev server came to
// evaluate this file with NODE_ENV=production, and the CSP it served then
// blocked every local MinIO image.
const __productionBuild = process.argv.includes("build");

// Dev-only allowance so impeccable live mode can load.
const __impeccableLiveDev = __productionBuild ? [] : (["http://localhost:8400"] as const);

// Local MinIO (docker-compose.yml) serves uploaded media over plain http.
// Outside production builds only; production media stays https-only.
const __localMediaDev = __productionBuild ? [] : (["http://localhost:9000"] as const);

export default defineConfig({
	plugins: [
		tailwindcss(),
		doorPage(),
		// @vite-pwa/sveltekit 2 wraps the sveltekit() plugin: the SvelteKit
		// options go first, the PWA options second.
		withPwa(
			{
				// Consult https://svelte.dev/docs/kit/integrations
				// for more information about preprocessors
				preprocess: vitePreprocess(),

				// adapter-node for Docker and Node.js environments
				adapter: adapter({ out: 'build', precompress: false, envPrefix: '' }),
				csp: {
					mode: 'nonce',
					directives: {
						'default-src': ['self'],
						// wasm-unsafe-eval: the Staff Scanner's QR decoder (WebAssembly) on
						// phones without a native BarcodeDetector. It allows compiling
						// WebAssembly only, not eval of JavaScript.
						'script-src': ['self', 'wasm-unsafe-eval', ...__impeccableLiveDev],
						'style-src': ['self', 'unsafe-inline'],
						'font-src': ['self'],
						'img-src': ['self', 'data:', 'blob:', 'https:', ...__localMediaDev],
						'media-src': ['self', ...__localMediaDev],
						'connect-src': [
							'self',
							'https://api.stripe.com',
							'https://js.stripe.com',
							...__impeccableLiveDev
						],
						'frame-src': ['https://js.stripe.com']
					}
				}
			},
			{
				// From the site root, as in v1: v2 takes Vite's base, which SvelteKit sets
				// to './', and registered ./sw.js relative to each page (/legal/sw.js).
				base: '/',
				scope: '/',
				registerType: 'autoUpdate',
				includeManifestIcons: false,
				// Disable auto-generated manifest - we use a custom endpoint
				manifest: false,
				generateSW: {
					globPatterns: ['**/*.{js,css,ico,png,svg,webp,woff,woff2,html}'],
					// The iPhone and iPad startup images (static/splash/): iOS fetches the one
					// it needs when the app is installed; nobody needs all of them cached.
					// Staging's icons (static/staging/): production never shows them.
					globIgnores: ['**/node_modules/**/*', '**/splash/**', '**/staging/**'],
					// The plugin also looks for prerendered pages, and this app has none:
					// a pattern that matches nothing stays a warning, as before v2.
					globStrict: false,
					// No navigateFallback: Workbox's NavigationRoute would answer every
					// navigation from the precache, and the plugin precaches offline.html as
					// `offline`, so binding it to '/offline.html' made the SW fail to install.
					navigateFallback: null,
					runtimeCaching: [
						{
							// Always fetch HTML pages from the network so server-side answers
							// (e.g. maintenance mode) are never bypassed by the service worker cache.
							// Only when the network fails, show the precached offline page: the one that
							// opens the door in the Staff app (scripts/door-page.ts), the same words
							// without it on the two other sites.
							urlPattern: ({ request }) => request.mode === 'navigate',
							handler: 'NetworkOnly',
							options: {
								plugins: [
									{
										// Copied into sw.js as it is written: it can use nothing from outside.
										// The sites are told apart as in `appAt` (src/lib/page-error.ts).
										handlerDidError: async ({ request }: { request: Request }) => {
											const { hostname, pathname } = new URL(request.url);
											const staff = /^(localhost|127\.0\.0\.1|germinal\.henga\.dev)/.test(hostname)
												? /^\/staff(\/|$)/.test(pathname)
												: /^staff[.-]/.test(hostname);
											const kept = (page: string) => caches.match(page, { ignoreSearch: true });
											return (staff && (await kept('/staff-offline'))) || (await kept('/offline')) || Response.error();
										}
									}
								]
							}
						},
						{
							urlPattern: /^https:\/\/api\./i,
							handler: 'NetworkFirst',
							options: {
								cacheName: 'api-cache',
								expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 /* 24 hours */ },
								networkTimeoutSeconds: 10
							}
						},
						{
							urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)$/i,
							handler: 'CacheFirst',
							options: {
								cacheName: 'image-cache',
								expiration: {
									maxEntries: 200,
									maxAgeSeconds: 60 * 60 * 24 * 30 /* 30 days */
								}
							}
						}
					]
				},
				devOptions: {
					enabled: false
				}
			}
		)
	],
	build: {
		// Vite inlines files under 4 KiB as data: URIs, which caught the smallest
		// @fontsource subsets, and the CSP's font-src 'self' blocks those. Fonts
		// stay files; other assets keep Vite's default.
		assetsInlineLimit: (filePath) => (/\.(?:woff2?|ttf|otf|eot)$/i.test(filePath) ? false : undefined)
	},
	ssr: {
		noExternal: ['pg-boss']
	}
});
