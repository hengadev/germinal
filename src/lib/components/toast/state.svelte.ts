import { getContext, onDestroy, setContext, untrack } from "svelte";
import type { Toast, ToastAction, ToastLevel } from "./types";

/** How many were asked for: the next one stands above them all. */
let asked = 0;

const MOST = 4;
/** Who leaves first when there are too many: what matters least, the oldest of it. */
const LEAVES_FIRST: ToastLevel[] = ["success", "info", "warning", "error"];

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

	/** Said in this very task: it goes with what is about to open, not with what is left. */
	private fresh = new Set<string>();

	/**
	 * An error stays until « Fermer », so it has no time of its own. A success or an
	 * information stays 4 seconds, unless it offers something to do: `durationMs` then.
	 */
	add(level: ToastLevel, title: string, message: string, durationMs: number = 4000, action?: ToastAction) {
		const id = crypto.randomUUID();
		const brief = (level === "success" || level === "info") && !action;
		// Untracked, because adding to the list also reads it: an effect that asks
		// for a toast would depend on the list it changes, and run again for ever.
		untrack(() => {
			// The same error again takes the place of the first, and is said again.
			const twins = level === "error" ? this.toasts.filter((t) => t.level === level && t.title === title && t.message === message) : [];
			for (const twin of twins) this.remove(twin.id);
			this.toasts.push({ id, place: asked++, level, title, message, action });
			while (this.toasts.length > MOST) {
				const older = this.toasts.slice(0, -1);
				const first = LEAVES_FIRST.map((level) => older.find((t) => t.level === level)).find(Boolean)!;
				this.remove(first.id);
			}
		});
		if (level === "error") {
			this.fresh.add(id);
			window.setTimeout(() => this.fresh.delete(id), 0);
			return;
		}
		this.toastToTimeoutMap.set(
			id,
			window.setTimeout(
				() => {
					this.remove(id);
				},
				brief ? 4000 : durationMs
			)
		);
	}

	success(title: string, message = "", durationMs?: number, action?: ToastAction) {
		this.add("success", title, message, durationMs, action);
	}

	error(title: string, message: string, action?: ToastAction) {
		this.add("error", title, message, undefined, action);
	}

	warning(title: string, message: string, durationMs?: number) {
		this.add("warning", title, message, durationMs);
	}

	info(title: string, message: string, durationMs?: number) {
		this.add("info", title, message, durationMs);
	}

	/**
	 * The errors of the page as it is now, to take away once another has opened. Not those
	 * that come with the move: said in the same breath, or on the way.
	 */
	errorsOfThisPage(): () => void {
		const there = this.toasts.filter((t) => t.level === "error" && !this.fresh.has(t.id)).map((t) => t.id);
		return () => {
			for (const id of there) this.remove(id);
		};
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
	const child: Pick<ToastState, keyof ToastState> = {
		get toasts() {
			return parent.toasts;
		},
		set toasts(value) {
			parent.toasts = value;
		},
		toastToTimeoutMap: parent.toastToTimeoutMap,
		add,
		success: (title, message = "", durationMs, action) => add("success", title, message, durationMs, action),
		error: (title, message, action) => add("error", title, message, undefined, action),
		warning: (title, message, durationMs) => add("warning", title, message, durationMs),
		info: (title, message, durationMs) => add("info", title, message, durationMs),
		errorsOfThisPage: () => parent.errorsOfThisPage(),
		remove: (id) => parent.remove(id),
	};
	return setContext(TOAST_KEY, child as ToastState);
}
