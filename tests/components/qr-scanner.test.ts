/** The camera of the scanner: it reads the tickets, or says that it cannot. */
import { render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import QrScanner from '../../src/lib/components/staff/QrScanner.svelte';
import { ticketReader } from '../../src/lib/staff/ticket-reader.ts';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: vi.fn() }));

const NO_READER = 'Le lecteur de billets n’est pas encore chargé. Cherchez le nom dans la liste.';
const said = () => screen.getByRole('status').textContent!.trim();

const reads = { detect: async () => [{ rawValue: 'https://germinalstudio.co/tickets/un-billet' }] } as never;
const onScan = vi.fn();
const track = { stop: vi.fn() };
const camera = vi.fn(async () => ({ getTracks: () => [track] }));

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: camera } });
	// The browser of the tests plays no video.
	vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
	vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
	vi.mocked(ticketReader).mockReset();
	onScan.mockClear();
	track.stop.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('the scanner', () => {
	it('reads a ticket, and has nothing to say', async () => {
		vi.mocked(ticketReader).mockResolvedValue(reads);
		render(QrScanner, { onScan });
		await vi.advanceTimersByTimeAsync(0);
		expect(said()).toBe('');
		await vi.advanceTimersByTimeAsync(500);
		expect(onScan).toHaveBeenCalledExactlyOnceWith('un-billet');
	});

	it('says that its reader has not come yet, then reads by itself', async () => {
		let come!: (reader: never) => void;
		vi.mocked(ticketReader).mockReturnValue(new Promise((resolve) => (come = resolve)));
		render(QrScanner, { onScan });
		await vi.advanceTimersByTimeAsync(3000);
		expect(said()).toBe(NO_READER);
		expect(onScan).not.toHaveBeenCalled();

		come(reads);
		await vi.advanceTimersByTimeAsync(500);
		expect(said()).toBe('');
		expect(onScan).toHaveBeenCalledOnce();

		await vi.advanceTimersByTimeAsync(10_000);
		expect(ticketReader).toHaveBeenCalledOnce();
	});

	it('asks again for a reader that did not come, as long as it is open', async () => {
		vi.mocked(ticketReader).mockRejectedValue(new Error('Failed to fetch'));
		render(QrScanner, { onScan });
		await vi.advanceTimersByTimeAsync(11_000);
		expect(ticketReader).toHaveBeenCalledTimes(3);
		expect(said()).toBe(NO_READER);
		expect(onScan).not.toHaveBeenCalled();

		vi.mocked(ticketReader).mockResolvedValue(reads);
		await vi.advanceTimersByTimeAsync(5500);
		expect(said()).toBe('');
		expect(onScan).toHaveBeenCalledOnce();
	});

	it('asks for nothing more once it is closed', async () => {
		vi.mocked(ticketReader).mockRejectedValue(new Error('Failed to fetch'));
		const { unmount } = render(QrScanner, { onScan });
		await vi.advanceTimersByTimeAsync(0);
		unmount();
		await vi.advanceTimersByTimeAsync(20_000);
		expect(ticketReader).toHaveBeenCalledOnce();
		expect(track.stop).toHaveBeenCalledOnce();
	});

	it('asks for nothing more when its reader fails after it is closed', async () => {
		let fail!: (error: Error) => void;
		vi.mocked(ticketReader).mockReturnValue(new Promise((_, reject) => (fail = reject)));
		const { unmount } = render(QrScanner, { onScan });
		unmount();
		fail(new Error('Failed to fetch'));
		await vi.advanceTimersByTimeAsync(20_000);
		expect(ticketReader).toHaveBeenCalledOnce();
	});

	it('lets the camera go when it is closed before the camera opens', async () => {
		vi.mocked(ticketReader).mockResolvedValue(reads);
		const { unmount } = render(QrScanner, { onScan });
		unmount();
		await vi.advanceTimersByTimeAsync(1000);
		expect(track.stop).toHaveBeenCalledOnce();
		expect(onScan).not.toHaveBeenCalled();
	});
});
