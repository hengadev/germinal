/**
 * The colours of a project's band on the home page (issue 085). A project may
 * carry a deep tint (#rrggbb) taken from its photographs; the band is then
 * that tint, with text that always reads on it. No tint, or a value that is
 * not #rrggbb, gives the ink band with white text.
 */

export interface BandColours {
	background: string;
	text: string;
	/** Hairlines: the text colour at 30 %. */
	rule: string;
}

const INK = '#171717';
const WHITE = '#ffffff';
const OFF_WHITE = '#fbefe2';
const LIGHT_TINT_LUMINANCE = 0.4;
const HEX = /^#([0-9a-fA-F]{6})$/;

/** The channels of a #rrggbb colour, or null when it is not one. */
function channelsOf(tint: string): [number, number, number] | null {
	const match = HEX.exec(tint);
	if (!match) return null;
	const value = parseInt(match[1], 16);
	return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** WCAG relative luminance of an sRGB colour, from 0 (black) to 1 (white). */
export function relativeLuminance([r, g, b]: [number, number, number]): number {
	const linear = (channel: number) => {
		const c = channel / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** Background, text and rule colours of a band, from its project's tint. */
export function bandColours(tint: string | null | undefined): BandColours {
	const channels = tint ? channelsOf(tint) : null;
	if (!channels) {
		return { background: INK, text: WHITE, rule: 'rgb(255 255 255 / 0.3)' };
	}
	const background = tint!.toLowerCase();
	const dark = relativeLuminance(channels) <= LIGHT_TINT_LUMINANCE;
	const text = dark ? OFF_WHITE : INK;
	const [r, g, b] = channelsOf(text)!;
	return { background, text, rule: `rgb(${r} ${g} ${b} / 0.3)` };
}
