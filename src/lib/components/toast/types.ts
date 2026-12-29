export type ToastLevel = "info" | "success" | "error" | "warning";

export interface Toast {
	id: string;
	/** Where it stands in the stack, from the bottom: the order they came in. */
	place: number;
	level: ToastLevel;
	title: string;
	message: string;
	/** One thing that can still be done about it, « Annuler » for instance. */
	action?: ToastAction;
}

export interface ToastAction {
	label: string;
	run: () => void;
}

export const TOAST_LEVELS = {
	Info: "info",
	Success: "success",
	Error: "error",
	Warning: "warning"
} as const satisfies Record<string, ToastLevel>;
