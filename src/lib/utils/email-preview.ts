/**
 * An email as its reader sees it, for an `<iframe sandbox="">`. The sandbox runs nothing, sends
 * no form and opens no window; what is put before the email does the rest: nothing is loaded from
 * outside (a picture would tell its owner that the email was read), and a link, which would open
 * in the frame in place of the email, goes nowhere.
 */
const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
const BEFORE =
	'<!DOCTYPE html>' +
	`<meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
	'<meta name="viewport" content="width=device-width">' +
	// Without a permission to open a window, the sandbox stops these.
	'<base target="_blank">' +
	'<style>a, area { pointer-events: none !important }</style>';

export const emailPreview = (html: string): string => BEFORE + html.replace(/^\s*<!doctype[^>]*>/i, '');
