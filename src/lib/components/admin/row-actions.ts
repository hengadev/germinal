import type { Component } from 'svelte';

/** One thing that can be done with a row. It opens a page, a window, or posts a form. */
export type RowActionItem = {
	/** In full words. */
	label: string;
	icon: Component<{ class?: string; 'aria-hidden'?: 'true' }>;
	/** What a screen reader hears where the action is written, when « label name » does not say it. */
	said?: string;
	/** It removes something: last in the menu, in red, after a line. */
	danger?: boolean;
	/** Why it cannot be done. The menu says it; an action written out leaves it out. */
	refused?: string;
	/** For the button of a form that opens under the row. */
	expanded?: boolean;
} & (
	| { href: string; run?: undefined; post?: undefined }
	/** `from`: the button that asked, where the keyboard goes back. */
	| { run: (from: HTMLButtonElement) => void; href?: undefined; post?: undefined }
	| {
			post: { action: string; fields?: Record<string, string>; doing: string; saved?: string };
			href?: undefined;
			run?: undefined;
	  }
);
