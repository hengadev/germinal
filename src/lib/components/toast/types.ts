export type ToastLevel = "info" | "success" | "error" | "warning";

export interface Toast {
	id: string;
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
