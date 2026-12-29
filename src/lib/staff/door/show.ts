import '../../../app.css';
import { flushSync, mount } from 'svelte';
import { adminDarkMode } from '#lib/stores/adminDarkMode.svelte.ts';
import type { StoredSnapshot } from '../offline/snapshot-store.ts';
import Door from './Door.svelte';

/** Puts the door in the place of « Pas de réseau », which only leaves once the door is drawn. */
export function showDoor(copy: StoredSnapshot): void {
	const offline = [...document.querySelectorAll('head > style, body > main')];
	const target = document.createElement('div');
	target.style.display = 'contents';
	document.body.append(target);
	try {
		mount(Door, { target, props: { copy } });
		flushSync();
	} catch (error) {
		target.remove();
		throw error;
	}
	for (const part of offline) part.remove();
	document.documentElement.classList.toggle('dark', adminDarkMode.get());
}
