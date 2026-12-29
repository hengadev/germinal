/**
 * Builds `staff-offline.html`, what the service worker answers in the Staff app when a page is
 * opened without a network (vite.config.ts): static/offline.html, with a script that opens the
 * door in its place when the phone holds a copy of the Day (src/lib/staff/door/).
 *
 * It is no page of SvelteKit, which could only draw it with a server, or prerender it without
 * the nonce of the CSP. But it is built with the app, and shares its files: the service worker
 * keeps those already, and a phone that never opens a door has only a few more.
 */
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const OFFLINE = 'static/offline.html';
const OPENS = 'src/lib/staff/door/open.ts';

/** « Pas de réseau » shows at once on the other sites. Here the door may be about to take its
 * place: it shows a moment later, by itself, whatever becomes of the script. */
const LATER = `<style>
			body > main {
				animation: later 0s 0.7s backwards;
			}
			@keyframes later {
				from {
					visibility: hidden;
				}
			}
		</style>`;

/** `script` from the root: the page is shown at the address asked for, whatever its depth. */
export function withDoor(offline: string, script: string): string {
	return offline
		.replace('</head>', () => `\t${LATER}\n\t</head>`)
		.replace('</body>', () => `\t<script type="module" src="/${script}"></script>\n\t</body>`);
}

export function doorPage(): Plugin {
	let opens: string;
	return {
		name: 'germinal:door-page',
		apply: 'build',
		applyToEnvironment: (environment) => environment.name === 'client',
		buildStart() {
			opens = this.emitFile({ type: 'chunk', id: OPENS, name: 'entry/door' });
		},
		generateBundle() {
			const source = withDoor(readFileSync(OFFLINE, 'utf8'), this.getFileName(opens));
			this.emitFile({ type: 'asset', fileName: 'staff-offline.html', source });
		}
	};
}
