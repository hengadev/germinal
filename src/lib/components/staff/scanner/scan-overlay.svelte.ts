/**
 * Shared open/close state of the scan overlay (issue 034), which lives at
 * the staff layout's top level: the BottomBar button and the desktop
 * sidebar drive it through this module.
 *
 * `eventId` is the Event being scanned; null means closed. `picking` is
 * the short list shown when several Events have a Day under way.
 */
export const scanOverlay = $state({
	eventId: null as string | null,
	picking: false
});

/**
 * The list of the arrivals has its own scan button beside its search, on a phone: the round
 * one of the bar would lie over the « Entrer » of a line.
 */
export const scanButton = $state({ inPage: false });

/** Open the overlay for `targets`: straight to the scanner, or the picker. */
export function openScanOverlay(targets: { eventId: string }[]): void {
	if (targets.length === 0) return;
	if (targets.length === 1) {
		scanOverlay.eventId = targets[0].eventId;
		scanOverlay.picking = false;
	} else {
		scanOverlay.eventId = null;
		scanOverlay.picking = true;
	}
}

export function closeScanOverlay(): void {
	scanOverlay.eventId = null;
	scanOverlay.picking = false;
}
