/**
 * The arrival just recorded, read aloud. Said from the layout: the card that
 * was tapped often leaves the list.
 */
import { tick } from 'svelte';
import { guests } from './helpers.ts';

export const arrivalSaid = $state({ text: '' });

export const arrivalSentence = (name: string, count: number) =>
	`${name}, ${guests(count)}, ${count === 1 ? 'entrée' : 'entrées'}`;

export async function sayArrival(name: string, count: number): Promise<void> {
	// Emptied first: the same sentence twice in a row would be heard only once.
	arrivalSaid.text = '';
	await tick();
	arrivalSaid.text = arrivalSentence(name, count);
}
