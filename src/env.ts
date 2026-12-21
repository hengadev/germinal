import { defineEnvVars } from '@sveltejs/kit/env';

// The environment variables browser code reads, through $app/env/public
// (SvelteKit 3). Server code reads #lib/server/env.ts, as before.
export const variables = defineEnvVars({
	PUBLIC_URL: {
		public: true,
		// Optional: the admin's ticket page falls back to the dev server's
		// address when it is unset.
		schema: (value) => value || undefined,
		description: "The site's public address, for links built in the browser (the admin ticket page's QR code)."
	}
});
