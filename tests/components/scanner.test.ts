/**
 * The scanner at the door: what it says of a Ticket, the hour of its meal, a server that does
 * not answer in time, and a Ticket left in front of the camera.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Scanner from '../../src/lib/components/staff/scanner/Scanner.svelte';
import { newPhone, phone, stored } from '../fixtures/phone-storage.ts';
import { refreshQueueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import ScanResult from '../../src/lib/components/staff/scanner/ScanResult.svelte';
import { findPartyByHash, getSnapshot } from '../../src/lib/staff/offline/snapshot-store.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { ticketReader } from '../../src/lib/staff/ticket-reader.ts';
import { answerWith } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: vi.fn() }));
vi.mock('#lib/staff/offline/snapshot-store.ts', async (original) => ({
	...(await original<object>()),
	findPartyByHash: vi.fn(),
	getSnapshot: vi.fn(),
}));

/** The tickets in front of the camera. */
let shown: string[] = [];
const ticket = (token: string) => `https://germinalstudio.co/tickets/${token}`;

const party = {
	id: 'r1',
	guestName: 'Paul Martin',
	quantity: 3,
	arrived: 0,
	balance: null,
	isComp: false,
	dietaryRequirements: null,
	enteredAt: null,
	meal: {
		service: 'dinner',
		time: '19 h 00',
		expectedFrom: '2099-01-22T14:00:00.000Z',
		expectedUntil: '2099-01-22T21:00:00.000Z',
	},
};
const found = (changes = {}) => Response.json({ type: 'success', status: 200, data: { scan: { party: { ...party, ...changes } } } });
const refused = (scanRefusal: string) => Response.json({ type: 'failure', status: 422, data: { scanRefusal } });
const USED = 'Paul Martin, 3 personnes : déjà entrées à 12 h 21.';

const server = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date('2099-01-22T19:30:00Z'));
	// Without animations, which the browser of the tests does not have.
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
	vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
	vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
	vi.mocked(ticketReader).mockResolvedValue({ detect: async () => shown.map((rawValue) => ({ rawValue })) } as never);
	vi.mocked(findPartyByHash).mockReset();
	vi.mocked(getSnapshot).mockReset();
	server.mockReset();
	vi.stubGlobal('fetch', server);
	shown = [];
	onlineState.online = true;
	newPhone();
});
afterEach(async () => {
	cleanup();
	phone.stores.clear();
	await refreshQueueState();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const draw = () => render(WithToasts, { component: Scanner as never, eventId: 'e1' });
/** The camera takes this many pictures. */
const pictures = (count: number) => vi.advanceTimersByTimeAsync(count * 400);
/** The one place where the scanner says things. */
const place = () => screen.getAllByRole('status')[0];
const said = () => place().textContent!.replace(/\s+/g, ' ').trim();
const enter = () => screen.queryByRole('button', { name: 'Faire entrer' });

describe('the meal of a party', () => {
	it('is read under the name when its Seating is the one under way', async () => {
		server.mockResolvedValue(found());
		draw();
		shown = [ticket('un')];
		await pictures(2);

		expect(screen.getByText('Dîner · 19 h 00')).toBeInTheDocument();
		expect(screen.queryByText(/^Attendus/)).toBeNull();
		expect(enter()).toBeEnabled();
	});

	it('is a warning when it is another one, and the party can still come in', async () => {
		vi.setSystemTime(new Date('2099-01-22T12:27:00Z'));
		server.mockResolvedValue(found());
		draw();
		shown = [ticket('un')];
		await pictures(2);

		expect(screen.getByText('Attendus au dîner de 19 h 00')).toBeInTheDocument();
		expect(screen.queryByText('Dîner · 19 h 00')).toBeNull();
		expect(enter()).toBeEnabled();
	});

	it('speaks of the Ticket when one person holds it', async () => {
		vi.setSystemTime(new Date('2099-01-22T12:27:00Z'));
		server.mockResolvedValue(found({ quantity: 1 }));
		draw();
		shown = [ticket('un')];
		await pictures(2);
		expect(screen.getByText('Billet pour le dîner de 19 h 00')).toBeInTheDocument();
	});
});

describe('a Ticket already used', () => {
	it('says who came in and when, and opens no sheet', async () => {
		server.mockResolvedValue(refused(USED));
		draw();
		shown = [ticket('un')];
		await pictures(2);

		expect(said()).toBe(USED);
		expect(enter()).toBeNull();
	});

	it('says it from the phone’s copy too, without a network', async () => {
		onlineState.online = false;
		vi.mocked(findPartyByHash).mockResolvedValue({ ...party, arrived: 3, enteredAt: '12 h 21' } as never);
		draw();
		shown = [ticket('un')];
		await pictures(2);

		await vi.waitFor(() => expect(said()).toBe(`Tout le groupe est déjà entré. ${USED}`));
		expect(enter()).toBeNull();
		expect(server).not.toHaveBeenCalled();
	});

	it('lets nobody in a second time without a network, the arrival still waiting on the phone', async () => {
		onlineState.online = false;
		vi.mocked(getSnapshot).mockResolvedValue({ timeZone: 'Europe/Paris' } as never);
		vi.mocked(findPartyByHash).mockResolvedValue({ ...party, quantity: 1 } as never);
		draw();
		shown = [ticket('un')];
		await pictures(1);
		await vi.waitFor(() => expect(enter()).toBeEnabled());
		await fireEvent.click(enter()!);
		await vi.waitFor(() => expect(said()).toBe('1 personne entrée.'));

		shown = [];
		await pictures(6);
		shown = [ticket('un')];
		await pictures(2);
		await vi.waitFor(() => expect(said()).toBe('Tout le groupe est déjà entré. Paul Martin, 1 personne : déjà entrée à 20 h 30.'));
		expect(enter()).toBeNull();
	});

	it('has nothing to press on its sheet', () => {
		render(WithToasts, { component: ScanResult as never, eventId: 'e1', party: { ...party, arrived: 3 }, offline: true, onDone() {}, onDismiss() {} });
		expect(screen.getByText('Tout le groupe est déjà entré.')).toBeInTheDocument();
		expect(enter()).toBeNull();
		expect(screen.queryByRole('spinbutton')).toBeNull();
	});
});

describe('an arrival recorded with a network', () => {
	it('is in the phone’s copy at once', async () => {
		phone.stores.set('day-snapshots', new Map([['e1', { eventId: 'e1', timeZone: 'Europe/Paris', seatings: [{ parties: [{ ...party }] }] }]]));
		server.mockImplementation(async () => found());
		answerWith({ type: 'success', status: 200, location: '/', data: { arrived: 3 } });
		draw();
		shown = [ticket('un')];
		await pictures(2);
		await fireEvent.click(enter()!);
		await vi.waitFor(() =>
			expect(stored('day-snapshots')).toMatchObject([{ seatings: [{ parties: [{ arrived: 3, enteredAt: '20\u00a0h\u00a030' }] }] }])
		);
	});
});

describe('a Ticket that the phone cannot find, without a network', () => {
	it('is never called unknown: the copy says how old it is, and a phone without one says so', async () => {
		onlineState.online = false;
		vi.mocked(findPartyByHash).mockResolvedValue(null);
		draw();
		shown = [ticket('un')];
		await pictures(1);
		await vi.waitFor(() => expect(said()).toBe('Pas de réseau : ce billet n’a pas pu être vérifié.'));

		vi.mocked(getSnapshot).mockResolvedValue({ seatings: [], takenAt: '2099-01-22T11:53:00Z', timeZone: 'Europe/Paris' } as never);
		shown = [ticket('deux')];
		await pictures(1);
		await vi.waitFor(() => expect(said()).toBe('Billet introuvable dans la copie de 12 h 53. Cherchez le nom dans la liste.'));
	});
});

describe('a server that is slow to answer', () => {
	/** As `fetch` does: giving up rejects, and what comes afterwards is not heard. */
	function slowServer() {
		const sent: { answer: (response: Response) => void; signal?: AbortSignal | null } = { answer: () => {} };
		server.mockImplementation(
			(_url, init) =>
				new Promise((resolve, reject) => {
					sent.answer = resolve;
					sent.signal = init!.signal;
					init!.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
				}),
		);
		return sent;
	}

	it('is waited for five seconds, then the phone’s copy answers and a late answer changes nothing', async () => {
		const sent = slowServer();
		vi.mocked(findPartyByHash).mockResolvedValue({ ...party, guestName: 'Copie du téléphone' } as never);
		draw();
		expect(said()).toBe('');
		shown = [ticket('un')];
		await pictures(1);
		expect(said()).toBe('Billet lu, vérification…');

		await vi.advanceTimersByTimeAsync(4900);
		expect(said()).toBe('Billet lu, vérification…');
		expect(findPartyByHash).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(100);
		await vi.waitFor(() => expect(screen.getByText('Copie du téléphone')).toBeInTheDocument());
		expect(screen.getByText(/^Données du téléphone/)).toBeInTheDocument();
		expect(onlineState.online).toBe(false);
		expect(said()).toBe('');

		expect(sent.signal!.aborted).toBe(true);
		sent.answer(found());
		await pictures(5);
		expect(screen.getByText('Copie du téléphone')).toBeInTheDocument();
		expect(screen.queryByText('Paul Martin')).toBeNull();
		expect(onlineState.online).toBe(false);
	});

	it('is heard when it answers in time', async () => {
		const sent = slowServer();
		draw();
		shown = [ticket('un')];
		await pictures(1);
		await vi.advanceTimersByTimeAsync(4000);
		sent.answer(found());
		await pictures(5);

		expect(screen.getByText('Paul Martin')).toBeInTheDocument();
		expect(findPartyByHash).not.toHaveBeenCalled();
		expect(onlineState.online).toBe(true);
	});
});

describe('a Ticket left in front of the camera', () => {
	it('is read once over twenty pictures, and again once it has been taken away', async () => {
		server.mockImplementation(async () => refused(USED));
		draw();
		shown = [ticket('un')];
		await pictures(20);
		expect(server).toHaveBeenCalledOnce();

		// A picture or two without it: a glare, a shake.
		shown = [];
		await pictures(2);
		shown = [ticket('un')];
		await pictures(2);
		expect(server).toHaveBeenCalledOnce();

		shown = [];
		await pictures(6);
		shown = [ticket('un')];
		await pictures(2);
		expect(server).toHaveBeenCalledTimes(2);
	});

	it('is not read again once its sheet is closed', async () => {
		server.mockImplementation(async () => found());
		draw();
		shown = [ticket('un')];
		await pictures(2);
		await fireEvent.click(screen.getByRole('button', { name: 'Fermer et reprendre le scan' }));
		await pictures(20);

		expect(server).toHaveBeenCalledOnce();
		expect(enter()).toBeNull();
	});

	it('leaves the next one to be read once the sheet of the first is closed', async () => {
		server.mockImplementation(async () => found());
		draw();
		shown = [ticket('un')];
		await pictures(2);
		shown = [ticket('deux')];
		await pictures(5);
		expect(server).toHaveBeenCalledOnce();

		await fireEvent.click(screen.getByRole('button', { name: 'Fermer et reprendre le scan' }));
		await pictures(2);
		expect(server).toHaveBeenCalledTimes(2);
	});
});

describe('the messages of the scanner', () => {
	it('all come in one place, kept from the start above the camera', async () => {
		server.mockImplementation(async () => refused(USED));
		const { container } = draw();
		const kept = place();
		const camera = container.querySelector('video')!;
		expect(kept).toHaveClass('h-24');
		expect(said()).toBe('');

		shown = ['https://example.com/autre-chose'];
		await pictures(2);
		expect(said()).toBe('QR non reconnu');

		shown = [ticket('un')];
		await pictures(2);
		expect(said()).toBe(USED);
		expect(place()).toBe(kept);
		expect(kept.nextElementSibling).toContainElement(camera);
	});
});
