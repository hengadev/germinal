// virtual:pwa-register, imported by the root layout (its types come with
// @vite-pwa/sveltekit 2's core package).
/// <reference types="@unplugin-pwa/core/vanillajs" />

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			message: string;
			code?: string;
		}

		interface Locals {
			user: {
				id: string;
				email: string;
				firstName: string;
				role: string;
				createdAt: Date;
			} | null;
			isAdminDomain: boolean;
			isStaffDomain: boolean;
			csrfToken: string;
		}

		interface PageData {
			csrfToken: string;
			/** The launch screen this page opens with (Admin and Staff apps), if any. */
			launchScreen?: { label: string } | null;
			/** The cookie without which this page is not shown again (Admin and Staff apps). */
			signedInMark?: string;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
