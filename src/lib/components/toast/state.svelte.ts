import { getContext, onDestroy, setContext, untrack } from "svelte";
import type { Toast, ToastAction, ToastLevel } from "./types";

/** How many were asked for: the next one stands above them all. */
let asked = 0;

export class ToastState {
	toasts = $state<Toast[]>([]);
	toastToTimeoutMap = new Map<string, number>();

	constructor() {
		onDestroy(() => {
			for (const timeout of this.toastToTimeoutMap.values()) {
				clearTimeout(timeout);
			}
			this.toastToTimeoutMap.clear();
		});
	}

	add(level: ToastLevel, title: string, message: string, durationMs: number = 4000, action?: ToastAction) {
		const id = crypto.randomUUID();
		// Untracked, because adding to the list also reads it: an effect that asks
		// for a toast would depend on the list it changes, and run again for ever.
		untrack(() => this.toasts.push({
			id,
			place: asked++,
			level,
			title,
			message,
			action
		}));
		this.toastToTimeoutMap.set(
			id,
			window.setTimeout(() => {
				this.remove(id);
			}, durationMs)
		);
	}

	success(title: string, message: string, durationMs?: number, action?: ToastAction) {
		this.add("success", title, message, durationMs, action);
	}

	error(title: string, message: string, durationMs?: number, action?: ToastAction) {
		this.add("error", title, message, durationMs, action);
	}

	warning(title: string, message: string, durationMs?: number) {
		this.add("warning", title, message, durationMs);
	}

	info(title: string, message: string, durationMs?: number) {
		this.add("info", title, message, durationMs);
	}

	remove(id: string) {
		const timeout = this.toastToTimeoutMap.get(id);
		if (timeout) {
			clearTimeout(timeout);
			this.toastToTimeoutMap.delete(id);
		}
		this.toasts = this.toasts.filter((toast) => toast.id !== id);
	}
}

const TOAST_KEY = Symbol("toast");

export function setToastContext() {
	return setContext(TOAST_KEY, new ToastState());
}

export function getToastContext() {
	return getContext<ReturnType<typeof setToastContext>>(TOAST_KEY);
}

/**
 * Give the components below a toast that can be quieted for a while:
 * while `quiet()` holds, their success and error toasts are dropped. The
 * Event editor quiets its tabs while it saves them all, and reports the
 * whole save in one toast of its own (issue 020). Call it after reading
 * the toast this component itself uses.
 */
export function setQuietableToastContext(quiet: () => boolean): ToastState {
	const parent = getToastContext();
	const add = (level: ToastLevel, title: string, message: string, durationMs?: number, action?: ToastAction) => {
		if (quiet() && (level === "success" || level === "error")) return;
		parent.add(level, title, message, durationMs, action);
	};
	const child: ToastState = {
		get toasts() {
			return parent.toasts;
		},
		set toasts(value) {
			parent.toasts = value;
		},
		toastToTimeoutMap: parent.toastToTimeoutMap,
		add,
		success: (title, message, durationMs, action) => add("success", title, message, durationMs, action),
		error: (title, message, durationMs, action) => add("error", title, message, durationMs, action),
		warning: (title, message, durationMs) => add("warning", title, message, durationMs),
		info: (title, message, durationMs) => add("info", title, message, durationMs),
		remove: (id) => parent.remove(id),
	};
	return setContext(TOAST_KEY, child);
}
