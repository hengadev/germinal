// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
	EditorSaveController,
	formatSavedAgo,
	type EditorSaveOptions,
	type EditorSaveTimers,
	type SaveOutcome,
} from '#lib/utils/editor-save.ts';

/** Timers the test moves by hand. */
function fakeTimers() {
	let time = 0;
	let nextId = 1;
	const pending = new Map<number, { at: number; callback: () => void }>();
	const timers: EditorSaveTimers = {
		setTimeout(callback, ms) {
			const id = nextId++;
			pending.set(id, { at: time + ms, callback });
			return id;
		},
		clearTimeout(handle) {
			pending.delete(handle as number);
		},
	};
	return {
		timers,
		now: () => time,
		advance(ms: number) {
			time += ms;
			for (const [id, timer] of [...pending].sort(([, a], [, b]) => a.at - b.at)) {
				if (timer.at > time) continue;
				pending.delete(id);
				timer.callback();
			}
		},
	};
}

/** A tab whose content is a string and whose saves the test settles. */
function fakeTab() {
	const submits: { sent: string; settle: (outcome: SaveOutcome) => void }[] = [];
	const tab = {
		value: 'saved',
		restored: 0,
		submits,
		serialize: () => tab.value,
		submit: () => new Promise<SaveOutcome>((resolve) => submits.push({ sent: tab.value, settle: resolve })),
		restore: () => {
			tab.value = 'saved';
			tab.restored++;
		},
		/** The Admin types `value`. */
		type(controller: EditorSaveController, id: string, value: string) {
			controller.touch(id);
			tab.value = value;
			controller.changed(id);
		},
	};
	return tab;
}

/** Let settled saves run their continuations. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(options: EditorSaveOptions = {}) {
	const clock = fakeTimers();
	const controller = new EditorSaveController({ timers: clock.timers, now: clock.now, ...options });
	return { clock, controller };
}

describe('EditorSaveController — draft mode', () => {
	it('saves a change after 2 s idle, not before', () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);

		tab.type(controller, 'essentiel', 'Dî');
		clock.advance(1500);
		tab.type(controller, 'essentiel', 'Dîner');
		clock.advance(1500);
		expect(tab.submits).toHaveLength(0);
		expect(controller.state('essentiel')).toBe('dirty');

		clock.advance(500);
		expect(tab.submits).toHaveLength(1);
		expect(tab.submits[0].sent).toBe('Dîner');
		expect(controller.state('essentiel')).toBe('saving');
	});

	it('saves at once when a field loses focus', () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);

		tab.type(controller, 'essentiel', 'Dîner');
		controller.blurred('essentiel');
		expect(tab.submits).toHaveLength(1);
		// The pending idle save does not run a second time.
		clock.advance(5000);
		expect(tab.submits).toHaveLength(1);
	});

	it('a blur with nothing changed saves nothing', () => {
		const { controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);
		controller.touch('essentiel');
		controller.blurred('essentiel');
		expect(tab.submits).toHaveLength(0);
	});

	it('never runs two saves of a tab at once, and queues one follow-up', async () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);

		tab.type(controller, 'essentiel', 'Dîner');
		controller.blurred('essentiel');
		tab.type(controller, 'essentiel', 'Dîner au jardin');
		tab.type(controller, 'essentiel', 'Dîner au jardin, Paris');
		controller.blurred('essentiel');
		clock.advance(5000);
		expect(tab.submits).toHaveLength(1);

		tab.submits[0].settle({ ok: true });
		await flush();
		expect(tab.submits).toHaveLength(2);
		expect(tab.submits[1].sent).toBe('Dîner au jardin, Paris');
		expect(controller.state('essentiel')).toBe('saving');

		tab.submits[1].settle({ ok: true });
		await flush();
		expect(tab.submits).toHaveLength(2);
		expect(controller.state('essentiel')).toBe('saved');
		expect(controller.isDirty()).toBe(false);
	});

	it('an explicit save during one in flight answers with the follow-up', async () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('lieu', tab);
		tab.type(controller, 'lieu', 'Paris');

		const first = controller.save('lieu');
		const second = controller.save('lieu');
		tab.submits[0].settle({ ok: true });
		await flush();
		expect(tab.submits).toHaveLength(2);
		tab.submits[1].settle({ ok: false, reason: 'failed' });
		expect(await second).toEqual({ ok: false, reason: 'failed' });
		expect(await first).toEqual({ ok: false, reason: 'failed' });
	});

	it('a refused save is invalid, keeps its changes and saves again when corrected', async () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('tarifs', tab);

		tab.type(controller, 'tarifs', 'menu sans prix');
		clock.advance(2000);
		tab.submits[0].settle({ ok: false, reason: 'invalid', message: 'Indiquez un prix.' });
		await flush();
		expect(controller.state('tarifs')).toBe('invalid');
		expect(controller.snapshot().messages.tarifs).toBe('Indiquez un prix.');
		expect(controller.snapshot().status).toBe('invalid');
		expect(controller.isDirty()).toBe(true);

		tab.type(controller, 'tarifs', 'menu à 90 €');
		expect(controller.state('tarifs')).toBe('invalid');
		clock.advance(2000);
		expect(tab.submits).toHaveLength(2);
		tab.submits[1].settle({ ok: true });
		await flush();
		expect(controller.state('tarifs')).toBe('saved');
		expect(controller.snapshot().messages.tarifs).toBeUndefined();
	});

	it('a refusal naming its fields (issue 017) is invalid like any other', async () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('lieu', tab);

		tab.type(controller, 'lieu', 'Paris, Mars/Olympus');
		clock.advance(2000);
		tab.submits[0].settle({
			ok: false,
			reason: 'invalid',
			message: 'Le fuseau horaire choisi est invalide.',
			fields: ['timeZone'],
		});
		await flush();
		expect(controller.state('lieu')).toBe('invalid');
		expect(controller.snapshot().messages.lieu).toBe('Le fuseau horaire choisi est invalide.');
		expect(controller.snapshot().status).toBe('invalid');
	});

	it('a failed save offers a retry that saves it again', async () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		const other = fakeTab();
		controller.register('essentiel', tab);
		controller.register('lieu', other);

		tab.type(controller, 'essentiel', 'Dîner');
		clock.advance(2000);
		tab.submits[0].settle({ ok: false, reason: 'failed' });
		await flush();
		expect(controller.snapshot().status).toBe('failed');
		expect(controller.isDirty()).toBe(true);

		const retried = controller.retry();
		expect(tab.submits).toHaveLength(2);
		expect(other.submits).toHaveLength(0);
		tab.submits[1].settle({ ok: true });
		expect(await retried).toEqual([{ id: 'essentiel', outcome: { ok: true } }]);
		expect(controller.snapshot().status).toBe('saved');
	});

	it('a submit that throws is a failed save', async () => {
		const { controller } = setup({ autosave: false });
		controller.register('essentiel', {
			serialize: () => 'x',
			submit: () => Promise.reject(new Error('réseau')),
		});
		expect(await controller.save('essentiel')).toEqual({ ok: false, reason: 'failed', message: 'réseau' });
		expect(controller.state('essentiel')).toBe('failed');
	});

	it('a cancelled save keeps the tab modified', async () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Public');
		const saving = controller.save('essentiel');
		tab.submits[0].settle({ ok: false, reason: 'cancelled' });
		await saving;
		expect(controller.state('essentiel')).toBe('dirty');
	});

	it('records when a save last went through', async () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);
		expect(controller.snapshot().lastSavedAt).toBeNull();
		tab.type(controller, 'essentiel', 'Dîner');
		clock.advance(2000);
		clock.advance(1000);
		tab.submits[0].settle({ ok: true });
		await flush();
		expect(controller.snapshot().lastSavedAt).toBe(3000);
	});

	it('with autosave off, a change only marks the tab', () => {
		const { clock, controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		controller.blurred('essentiel');
		clock.advance(10_000);
		expect(tab.submits).toHaveLength(0);
		expect(controller.state('essentiel')).toBe('dirty');
	});

	it('with autosave off, a change during a save leaves the tab modified', async () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		const saving = controller.save('essentiel');
		tab.type(controller, 'essentiel', 'Dîner au jardin');
		tab.submits[0].settle({ ok: true });
		await saving;
		expect(tab.submits).toHaveLength(1);
		expect(controller.state('essentiel')).toBe('dirty');
		// Putting back what was saved is no change.
		tab.type(controller, 'essentiel', 'Dîner');
		expect(controller.state('essentiel')).toBe('clean');
	});
});

describe('EditorSaveController — tabs that never save themselves', () => {
	it('a tab registered without autosave only marks its changes, beside one that saves itself', () => {
		const { clock, controller } = setup();
		const text = fakeTab();
		const seatings = fakeTab();
		controller.register('essentiel', text);
		controller.register('dates-seances', seatings, { autosave: false });

		text.type(controller, 'essentiel', 'Dîner');
		seatings.type(controller, 'dates-seances', '2 séances');
		controller.blurred('dates-seances');
		clock.advance(10_000);
		expect(text.submits).toHaveLength(1);
		expect(seatings.submits).toHaveLength(0);
		expect(controller.state('dates-seances')).toBe('dirty');
	});

	it('still saves when asked, and a change during that save waits for the next one', async () => {
		const { clock, controller } = setup();
		const seatings = fakeTab();
		controller.register('dates-seances', seatings, { autosave: false });
		seatings.type(controller, 'dates-seances', '2 séances');
		const saving = controller.save('dates-seances');
		seatings.type(controller, 'dates-seances', '3 séances');
		seatings.submits[0].settle({ ok: true });
		await saving;
		clock.advance(10_000);
		expect(seatings.submits).toHaveLength(1);
		expect(controller.state('dates-seances')).toBe('dirty');
	});
});

describe('EditorSaveController — leaving', () => {
	it('flush saves at once every change waiting for its idle time, and only those', () => {
		const { clock, controller } = setup();
		const text = fakeTab();
		const lieu = fakeTab();
		const seatings = fakeTab();
		controller.register('essentiel', text);
		controller.register('lieu', lieu);
		controller.register('dates-seances', seatings, { autosave: false });
		text.type(controller, 'essentiel', 'Dîner');
		seatings.type(controller, 'dates-seances', '2 séances');
		controller.touch('lieu');

		controller.flush();
		expect(text.submits).toHaveLength(1);
		expect(lieu.submits).toHaveLength(0);
		expect(seatings.submits).toHaveLength(0);
		// The idle save does not run a second time.
		clock.advance(5000);
		expect(text.submits).toHaveLength(1);
	});

	it('idle resolves once every save in flight is over, follow-ups included', async () => {
		const { controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		controller.blurred('essentiel');
		tab.type(controller, 'essentiel', 'Dîner au jardin');

		let settled = false;
		const idle = controller.idle().then(() => (settled = true));
		tab.submits[0].settle({ ok: true });
		await flush();
		expect(tab.submits).toHaveLength(2);
		expect(settled).toBe(false);
		tab.submits[1].settle({ ok: true });
		await idle;
		expect(controller.isDirty()).toBe(false);
	});

	it('idle resolves at once when nothing is being saved', async () => {
		const { controller } = setup();
		controller.register('essentiel', fakeTab());
		await expect(controller.idle()).resolves.toBeUndefined();
	});

	it('a tab saved after another waits for its save in flight, then sends what it holds', async () => {
		const { controller } = setup();
		const seatings = fakeTab();
		const pricing = fakeTab();
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing, { after: ['dates-seances'] });
		seatings.type(controller, 'dates-seances', 'un jour');
		controller.blurred('dates-seances');
		pricing.type(controller, 'tarifs', '45 €');
		controller.blurred('tarifs');

		await flush();
		expect(pricing.submits).toHaveLength(0);
		expect(controller.state('tarifs')).toBe('saving');
		// The Seatings save brings the new Service into pricing.
		pricing.value = '45 €, nouveau service';
		seatings.submits[0].settle({ ok: true });
		await flush();
		expect(pricing.submits.map((submit) => submit.sent)).toEqual(['45 €, nouveau service']);
		pricing.submits[0].settle({ ok: true });
		await flush();
		expect(controller.state('tarifs')).toBe('saved');
		// What it held when sent is saved: no follow-up save.
		expect(pricing.submits).toHaveLength(1);
	});

	it('a tab saved after another first sends that one’s waiting change', async () => {
		const { clock, controller } = setup();
		const seatings = fakeTab();
		const pricing = fakeTab();
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing, { after: ['dates-seances'] });
		seatings.type(controller, 'dates-seances', 'un jour');
		pricing.type(controller, 'tarifs', '45 €');
		controller.blurred('tarifs');

		expect(seatings.submits).toHaveLength(1);
		await flush();
		expect(pricing.submits).toHaveLength(0);
		seatings.submits[0].settle({ ok: false, reason: 'invalid' });
		await flush();
		// A refused Seatings save does not hold pricing back.
		expect(pricing.submits).toHaveLength(1);
		clock.advance(5000);
		expect(seatings.submits).toHaveLength(1);
	});

	it('a tab saved after another saves at once when that one has nothing to save', () => {
		const { controller } = setup();
		const seatings = fakeTab();
		const pricing = fakeTab();
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing, { after: ['dates-seances'] });
		pricing.type(controller, 'tarifs', '45 €');
		controller.blurred('tarifs');
		expect(seatings.submits).toHaveLength(0);
		expect(pricing.submits).toHaveLength(1);
	});
});

describe('EditorSaveController — a tab that follows another', () => {
	/** « Menus & tarifs » follows « Dates & séances »: a Day picked there has a price here. */
	function setupBoth(options: EditorSaveOptions = {}, same?: (saved: string, now: string) => boolean) {
		const { clock, controller } = setup(options);
		const seatings = fakeTab();
		const pricing = Object.assign(fakeTab(), { same });
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing, { after: ['dates-seances'] });
		/** The Admin picks a Day: both tabs change, only the first is told. */
		const pickDay = (day: string, price: string) => {
			controller.touch('dates-seances');
			pricing.value = price;
			seatings.type(controller, 'dates-seances', day);
		};
		return { clock, controller, seatings, pricing, pickDay };
	}

	it('counts both as modified, and saves both, the followed one first', async () => {
		const { controller, seatings, pricing, pickDay } = setupBoth({ mode: 'published' });
		pickDay('29 janvier', '29 janvier : 72 €');
		expect(controller.snapshot()).toMatchObject({ dirtyCount: 2, tabs: { 'dates-seances': 'dirty', tarifs: 'dirty' } });

		const all = controller.saveAll();
		seatings.submits[0].settle({ ok: true });
		await flush();
		pricing.submits[0].settle({ ok: true });
		expect((await all).map(({ id, outcome }) => [id, outcome.ok])).toEqual([['dates-seances', true], ['tarifs', true]]);
		expect(controller.isDirty()).toBe(false);
	});

	it('puts both back as saved', () => {
		const { controller, seatings, pricing, pickDay } = setupBoth({ mode: 'published' });
		pickDay('29 janvier', '29 janvier : 72 €');
		controller.discardAll();
		expect([seatings.value, pricing.value]).toEqual(['saved', 'saved']);
		expect(controller.isDirty()).toBe(false);
	});

	it('puts the follower back even when only the tab it follows is modified, not the other way round', () => {
		const day = setupBoth({ mode: 'published' });
		day.seatings.type(day.controller, 'dates-seances', 'sans le 28');
		day.controller.discardAll();
		expect([day.seatings.restored, day.pricing.restored]).toEqual([1, 1]);

		const price = setupBoth({ mode: 'published' });
		price.pricing.type(price.controller, 'tarifs', '80 €');
		price.controller.discardAll();
		expect([price.seatings.restored, price.pricing.restored]).toEqual([0, 1]);
	});

	it('leaves alone a follower with nothing new, and the tab followed when only the follower changes', () => {
		const hour = setupBoth({ mode: 'published' });
		hour.seatings.type(hour.controller, 'dates-seances', '20:00');
		expect(hour.controller.snapshot().tabs).toEqual({ 'dates-seances': 'dirty', tarifs: 'clean' });

		const price = setupBoth({ mode: 'published' });
		price.pricing.type(price.controller, 'tarifs', '80 €');
		expect(price.controller.snapshot().tabs).toEqual({ 'dates-seances': 'clean', tarifs: 'dirty' });
	});

	it('a draft saves both by itself, after 2 s or as a field is left', async () => {
		const { clock, controller, seatings, pricing, pickDay } = setupBoth();
		pickDay('29 janvier', '29 janvier : 72 €');
		clock.advance(2000);
		expect(seatings.submits).toHaveLength(1);
		expect(pricing.submits).toHaveLength(0);
		seatings.submits[0].settle({ ok: true });
		await flush();
		expect(pricing.submits.map((submit) => submit.sent)).toEqual(['29 janvier : 72 €']);
		pricing.submits[0].settle({ ok: true });
		await flush();

		pickDay('30 janvier', '30 janvier : 72 €');
		controller.blurred('dates-seances');
		seatings.submits[1].settle({ ok: true });
		await flush();
		expect(pricing.submits.map((submit) => submit.sent)).toEqual(['29 janvier : 72 €', '30 janvier : 72 €']);
	});

	it('a draft sends a price kept waiting by a refused Day once that Day is saved', async () => {
		const { clock, controller, seatings, pricing, pickDay } = setupBoth();
		pickDay('29 janvier sans repas', '29 janvier : 72 €');
		clock.advance(2000);
		seatings.submits[0].settle({ ok: false, reason: 'invalid' });
		await flush();
		pricing.submits[0].settle({ ok: false, reason: 'cancelled' });
		await flush();
		expect(controller.snapshot().tabs).toEqual({ 'dates-seances': 'invalid', tarifs: 'dirty' });

		seatings.type(controller, 'dates-seances', '29 janvier, dîner');
		controller.blurred('dates-seances');
		seatings.submits[1].settle({ ok: true });
		await flush();
		expect(pricing.submits).toHaveLength(2);
		pricing.submits[1].settle({ ok: true });
		await flush();
		expect(controller.isDirty()).toBe(false);
		expect(seatings.submits).toHaveLength(2);
	});

	it('an Event on sale never sends that price by itself', async () => {
		const { controller, seatings, pricing, pickDay } = setupBoth({ mode: 'published' });
		pickDay('29 janvier', '29 janvier : 72 €');
		const saving = controller.save('dates-seances');
		seatings.submits[0].settle({ ok: true });
		await saving;
		await flush();
		expect(pricing.submits).toHaveLength(0);
		expect(controller.state('tarifs')).toBe('dirty');
	});

	it('has nothing to save when the tab says that the difference is not one', async () => {
		const fewer = (saved: string, now: string) => saved.startsWith(now);
		const { controller, pricing, pickDay } = setupBoth({ mode: 'published' }, fewer);
		pickDay('sans le 24', 'save');
		expect(controller.snapshot().tabs).toEqual({ 'dates-seances': 'dirty', tarifs: 'clean' });

		pricing.type(controller, 'tarifs', '80 €');
		const saving = controller.save('tarifs');
		pricing.value = 'save';
		pricing.submits[0].settle({ ok: false, reason: 'cancelled' });
		await saving;
		expect(controller.state('tarifs')).toBe('clean');
	});
});

describe('EditorSaveController — another screen has saved the same Event', () => {
	it('brings every tab without a change up to what is saved, and keeps the others', async () => {
		const { controller } = setup({ autosave: false, shown: '9:00' });
		const [untouched, touched, saved, typed] = [fakeTab(), fakeTab(), fakeTab(), fakeTab()];
		controller.register('lieu', untouched);
		controller.register('programme', touched);
		controller.register('tarifs', saved);
		controller.register('essentiel', typed);
		controller.touch('programme');
		saved.type(controller, 'tarifs', '80 €');
		const saving = controller.save('tarifs');
		saved.submits[0].settle({ ok: true });
		await saving;
		typed.type(controller, 'essentiel', 'Dîner');

		controller.show('9:30');
		controller.followSaved();
		expect([untouched, touched, saved, typed].map((tab) => tab.restored)).toEqual([1, 1, 1, 0]);
		expect(typed.value).toBe('Dîner');
		expect(controller.snapshot().dirtyCount).toBe(1);
		// What they now hold is what is saved, until they are touched again.
		touched.type(controller, 'programme', 'Concert');
		expect(controller.state('programme')).toBe('dirty');
	});

	it('keeps a change that no input reported', () => {
		const { controller } = setup({ autosave: false, shown: '9:00' });
		const photos = fakeTab();
		controller.register('visuels', photos);
		controller.touch('visuels');
		photos.value = 'uploaded';
		controller.show('9:30');
		controller.followSaved();
		expect(photos.value).toBe('uploaded');
		expect(controller.state('visuels')).toBe('dirty');
	});
});

describe('EditorSaveController — an Event changed on two screens', () => {
	/** Three tabs filled from the Event as it was at « 9:00 », and the change each save was sent with. */
	function opened() {
		const { controller } = setup({ mode: 'published', shown: '9:00' });
		const sentWith: string[] = [];
		const tabs = Object.fromEntries(
			['essentiel', 'lieu', 'tarifs'].map((id) => {
				const tab = fakeTab();
				controller.register(id, { ...tab, serialize: tab.serialize, submit: (known) => (sentWith.push(`${id} ${known}`), tab.submit()) });
				return [id, tab];
			})
		);
		return { controller, tabs, sentWith };
	}
	const outdated = { ok: false, reason: 'outdated', changedAt: '9:30' } as const;

	it('sends each tab with the change it was filled from, and its own changes after that', async () => {
		const { controller, tabs, sentWith } = opened();
		tabs.lieu.type(controller, 'lieu', 'Paris');
		tabs.essentiel.type(controller, 'essentiel', 'Dîner');
		const all = controller.saveAll();
		controller.ownChange('9:00', '9:10', 'essentiel');
		tabs.essentiel.submits[0].settle({ ok: true });
		await flush();
		controller.ownChange('9:10', '9:11', 'lieu');
		tabs.lieu.submits[0].settle({ ok: true });
		await all;

		tabs.tarifs.type(controller, 'tarifs', '80 €');
		void controller.saveAll();
		expect(sentWith).toEqual(['essentiel 9:00', 'lieu 9:10', 'tarifs 9:11']);
	});

	it('stops at the first tab that is outdated, and keeps the changes of all', async () => {
		const { controller, tabs, sentWith } = opened();
		tabs.essentiel.type(controller, 'essentiel', 'Dîner');
		tabs.lieu.type(controller, 'lieu', 'Paris');
		const all = controller.saveAll();
		tabs.essentiel.submits[0].settle(outdated);
		expect(await all).toEqual([{ id: 'essentiel', outcome: outdated }]);
		expect([controller.state('essentiel'), controller.state('lieu')]).toEqual(['dirty', 'dirty']);

		// Asked and answered: it goes over that change, not over a later one.
		controller.replace('9:30');
		void controller.saveAll();
		expect(sentWith).toEqual(['essentiel 9:00', 'essentiel 9:30']);
	});

	it('a tab that holds edits keeps the change it knew when the page data moves on; the others follow', () => {
		const { controller, tabs, sentWith } = opened();
		tabs.essentiel.type(controller, 'essentiel', 'Dîner');
		expect(controller.hasOlder()).toBe(false);
		controller.show('9:30');
		expect(controller.hasOlder()).toBe(true);
		controller.followSaved();
		expect([tabs.essentiel, tabs.lieu, tabs.tarifs].map((tab) => tab.restored)).toEqual([0, 1, 1]);
		controller.followSaved();
		expect(tabs.lieu.restored).toBe(1);

		// This page then publishes, say: that does not tell the first tab what it missed.
		controller.ownChange('9:30', '9:40');
		tabs.lieu.type(controller, 'lieu', 'Paris');
		void controller.save('essentiel');
		void controller.save('lieu');
		expect(sentWith).toEqual(['essentiel 9:00', 'lieu 9:40']);
	});

	it('a tab whose changes are dropped is as new as the page data', () => {
		const { controller, tabs, sentWith } = opened();
		tabs.essentiel.type(controller, 'essentiel', 'Dîner');
		controller.show('9:30');
		controller.discardAll();
		tabs.essentiel.type(controller, 'essentiel', 'Concert');
		void controller.save('essentiel');
		expect(sentWith).toEqual(['essentiel 9:30']);
	});
});

describe('EditorSaveController — published mode', () => {
	it('holds changes: nothing saves by itself', () => {
		const { clock, controller } = setup({ mode: 'published' });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		controller.blurred('essentiel');
		clock.advance(10_000);
		expect(tab.submits).toHaveLength(0);
		expect(controller.state('essentiel')).toBe('dirty');
		expect(controller.snapshot().dirtyCount).toBe(1);
	});

	it('sees what a field writes as it is left', () => {
		const { controller } = setup({ mode: 'published' });
		const tab = fakeTab();
		controller.register('dates-seances', tab);
		controller.touch('dates-seances');
		tab.value = '20:15';
		controller.blurred('dates-seances');
		expect(controller.state('dates-seances')).toBe('dirty');
		expect(tab.submits).toHaveLength(0);
	});

	it('switching to published cancels a pending draft save', () => {
		const { clock, controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		controller.setMode('published');
		clock.advance(5000);
		expect(tab.submits).toHaveLength(0);
	});

	it('saves what was held, by itself, once the Event is a draft again', async () => {
		const { clock, controller } = setup({ mode: 'published' });
		const [text, untouched] = [fakeTab(), fakeTab()];
		controller.register('essentiel', text);
		controller.register('lieu', untouched);
		text.type(controller, 'essentiel', 'Dîner');

		controller.setMode('draft');
		expect(text.submits).toHaveLength(0);
		clock.advance(2000);
		expect(text.submits.map(({ sent }) => sent)).toEqual(['Dîner']);
		text.submits[0].settle({ ok: true });
		await flush();
		expect(controller.snapshot().status).toBe('saved');
		expect(controller.isDirty()).toBe(false);
		clock.advance(10_000);
		expect(untouched.submits).toHaveLength(0);
	});

	it('saves both tabs that were held, once back to a draft, the one that waits for the other last', async () => {
		const { clock, controller } = setup({ mode: 'published' });
		const [seatings, pricing] = [fakeTab(), fakeTab()];
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing, { after: ['dates-seances'] });
		pricing.type(controller, 'tarifs', '80 €');
		seatings.type(controller, 'dates-seances', '20:00');

		controller.setMode('draft');
		clock.advance(2000);
		expect(seatings.submits).toHaveLength(1);
		expect(pricing.submits).toHaveLength(0);
		seatings.submits[0].settle({ ok: true });
		await flush();
		pricing.submits[0].settle({ ok: true });
		await flush();
		expect(controller.isDirty()).toBe(false);
	});

	it('back to a draft, tries a refused tab again, and keeps it when it is refused once more', async () => {
		const { clock, controller } = setup({ mode: 'published' });
		const tab = fakeTab();
		controller.register('lieu', tab);
		tab.type(controller, 'lieu', 'Pari');
		const refused = controller.saveAll();
		tab.submits[0].settle({ ok: false, reason: 'invalid', message: 'Ville inconnue' });
		await refused;

		controller.setMode('draft');
		clock.advance(2000);
		expect(tab.submits).toHaveLength(2);
		tab.submits[1].settle({ ok: false, reason: 'invalid', message: 'Ville inconnue' });
		await flush();
		expect(controller.state('lieu')).toBe('invalid');
		expect(tab.value).toBe('Pari');
	});

	it('back to a draft during a save, saves what was typed meanwhile once it is over', async () => {
		const { controller } = setup({ mode: 'published' });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		void controller.saveAll();
		tab.type(controller, 'essentiel', 'Dîner d’été');

		controller.setMode('draft');
		tab.submits[0].settle({ ok: true });
		await flush();
		expect(tab.submits.map(({ sent }) => sent)).toEqual(['Dîner', 'Dîner d’été']);
	});

	it('back to a draft, leaves to its button a tab that never saves itself', () => {
		const { clock, controller } = setup({ mode: 'published' });
		const tab = fakeTab();
		controller.register('apres-evenement', tab, { autosave: false });
		tab.type(controller, 'apres-evenement', 'Merci');
		controller.setMode('draft');
		clock.advance(10_000);
		expect(tab.submits).toHaveLength(0);
		expect(controller.state('apres-evenement')).toBe('dirty');
	});

	it('saveAll saves modified tabs one after the other, Seatings before pricing', async () => {
		const { controller } = setup({ mode: 'published' });
		const seatings = fakeTab();
		const pricing = fakeTab();
		const untouched = fakeTab();
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing);
		controller.register('programme', untouched);
		pricing.type(controller, 'tarifs', 'menu');
		seatings.type(controller, 'dates-seances', 'séance');

		const all = controller.saveAll();
		expect(seatings.submits).toHaveLength(1);
		expect(pricing.submits).toHaveLength(0);
		seatings.submits[0].settle({ ok: true });
		await flush();
		expect(pricing.submits).toHaveLength(1);
		pricing.submits[0].settle({ ok: true });

		expect(await all).toEqual([
			{ id: 'dates-seances', outcome: { ok: true } },
			{ id: 'tarifs', outcome: { ok: true } },
		]);
		expect(untouched.submits).toHaveLength(0);
		expect(controller.isDirty()).toBe(false);
		expect(controller.snapshot().status).toBe('saved');
	});

	it('saveAll reports a partial failure and goes on with the other tabs', async () => {
		const { controller } = setup({ mode: 'published' });
		const seatings = fakeTab();
		const pricing = fakeTab();
		controller.register('dates-seances', seatings);
		controller.register('tarifs', pricing);
		seatings.type(controller, 'dates-seances', 'séance');
		pricing.type(controller, 'tarifs', 'menu');

		const all = controller.saveAll();
		seatings.submits[0].settle({ ok: false, reason: 'invalid', message: 'Capacité manquante' });
		await flush();
		pricing.submits[0].settle({ ok: true });
		expect(await all).toEqual([
			{ id: 'dates-seances', outcome: { ok: false, reason: 'invalid', message: 'Capacité manquante' } },
			{ id: 'tarifs', outcome: { ok: true } },
		]);
		expect(controller.state('dates-seances')).toBe('invalid');
		expect(controller.state('tarifs')).toBe('saved');
		expect(controller.snapshot().dirtyCount).toBe(1);
		expect(controller.isDirty()).toBe(true);
	});

	it('discardAll puts every modified tab back as saved', () => {
		const { controller } = setup({ mode: 'published' });
		const a = fakeTab();
		const b = fakeTab();
		const untouched = fakeTab();
		controller.register('essentiel', a);
		controller.register('lieu', b);
		controller.register('programme', untouched);
		a.type(controller, 'essentiel', 'Dîner');
		b.type(controller, 'lieu', 'Paris');

		controller.discardAll();
		expect(a.restored).toBe(1);
		expect(b.restored).toBe(1);
		expect(untouched.restored).toBe(0);
		expect(controller.isDirty()).toBe(false);
		expect(controller.snapshot().dirtyCount).toBe(0);
		expect(controller.state('essentiel')).toBe('clean');
	});
});

describe('EditorSaveController — isDirty (the leave guard)', () => {
	it('an untouched editor is never dirty', () => {
		const { controller } = setup();
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.value = 'set up on mount';
		expect(controller.isDirty()).toBe(false);
	});

	it('a tab touched but not changed is not dirty', () => {
		const { controller } = setup();
		controller.register('essentiel', fakeTab());
		controller.touch('essentiel');
		expect(controller.isDirty()).toBe(false);
	});

	it('keeps the first snapshot across later touches', () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		controller.touch('essentiel');
		expect(controller.isDirty()).toBe(true);
	});

	it('putting a field back as it was is not a change', () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		tab.type(controller, 'essentiel', 'saved');
		expect(controller.isDirty()).toBe(false);
		expect(controller.state('essentiel')).toBe('clean');
	});

	it('sees a change no input reported', () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		controller.register('visuels', tab);
		controller.touch('visuels');
		tab.value = 'uploaded';
		expect(controller.isDirty()).toBe(true);
		expect(controller.state('visuels')).toBe('dirty');
	});

	it('a save cleans that tab only, until it is edited again', async () => {
		const { controller } = setup({ autosave: false });
		const a = fakeTab();
		const b = fakeTab();
		controller.register('essentiel', a);
		controller.register('lieu', b);
		a.type(controller, 'essentiel', 'Dîner');
		b.type(controller, 'lieu', 'Paris');

		const saving = controller.save('essentiel');
		a.submits[0].settle({ ok: true });
		await saving;
		expect(controller.isDirty()).toBe(true);
		// The tab refreshing itself from the saved data is no edit.
		a.value = 'Dîner (EN generated)';
		expect(controller.state('essentiel')).toBe('saved');

		const savingB = controller.save('lieu');
		b.submits[0].settle({ ok: true });
		await savingB;
		expect(controller.isDirty()).toBe(false);

		a.type(controller, 'essentiel', 'Déjeuner');
		expect(controller.isDirty()).toBe(true);
	});

	it('an unregistered tab no longer counts', () => {
		const { controller } = setup({ autosave: false });
		const tab = fakeTab();
		const unregister = controller.register('essentiel', tab);
		tab.type(controller, 'essentiel', 'Dîner');
		unregister();
		expect(controller.isDirty()).toBe(false);
	});
});

describe('EditorSaveController — snapshot', () => {
	it('reports the most pressing status and notifies subscribers', async () => {
		const { controller } = setup({ autosave: false });
		const a = fakeTab();
		const b = fakeTab();
		controller.register('essentiel', a);
		controller.register('lieu', b);
		const statuses: string[] = [];
		controller.subscribe((snapshot) => statuses.push(snapshot.status));

		a.type(controller, 'essentiel', 'Dîner');
		b.type(controller, 'lieu', 'Paris');
		expect(controller.snapshot().dirtyCount).toBe(2);
		const saving = controller.save('essentiel');
		expect(controller.snapshot().status).toBe('saving');
		a.submits[0].settle({ ok: true });
		await saving;
		expect(controller.snapshot().status).toBe('dirty');
		const changes = statuses.filter((status, i) => status !== statuses[i - 1]);
		expect(changes).toEqual(['clean', 'dirty', 'saving', 'dirty']);
	});
});

describe('formatSavedAgo', () => {
	const minute = 60_000;
	it('says how long ago, in French', () => {
		expect(formatSavedAgo(0, 10_000)).toBe('à l’instant');
		expect(formatSavedAgo(0, 2 * minute)).toBe('il y a 2 min');
		expect(formatSavedAgo(0, 3 * 60 * minute)).toBe('il y a 3 h');
		expect(formatSavedAgo(0, 2 * 24 * 60 * minute)).toBe('il y a 2 j');
	});
});
