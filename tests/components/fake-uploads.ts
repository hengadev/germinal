/** Stands in for the sendings of `MediaUpload`: each waits for the test to answer it. */
import { fireEvent } from '@testing-library/svelte';
import { vi } from 'vitest';

export class FakeUpload {
	static sent: FakeUpload[] = [];
	upload: { onprogress?: (e: object) => void; onload?: () => void } = {};
	onload?: () => void;
	onerror?: () => void;
	onabort?: () => void;
	status = 0;
	responseText = '';
	aborted = false;
	body!: FormData;
	open() {}
	send(body: FormData) {
		this.body = body;
		FakeUpload.sent.push(this);
	}
	abort() {
		this.aborted = true;
		this.onabort?.();
	}
	progress(pct: number) {
		this.upload.onprogress?.({ lengthComputable: true, loaded: pct, total: 100 });
	}
	arrive(id: string, type: 'image' | 'video' = 'image') {
		this.status = 201;
		this.responseText = JSON.stringify({ success: true, media: [{ id, url: `/${id}`, type }] });
		this.onload?.();
	}
	answer(status: number, message: string) {
		this.status = status;
		this.responseText = JSON.stringify({ message });
		this.onload?.();
	}
	drop() {
		this.onerror?.();
	}
}

/** Before each test: no real request, and the previews jsdom cannot make. */
export function fakeUploads() {
	FakeUpload.sent = [];
	vi.stubGlobal('XMLHttpRequest', FakeUpload);
	URL.createObjectURL = () => 'blob:preview';
	URL.revokeObjectURL = () => {};
}

const HEADS = { jpeg: [0xff, 0xd8, 0xff, 0xe0], pdf: [0x25, 0x50, 0x44, 0x46] };

export function file(name: string, { kind = 'jpeg' as keyof typeof HEADS, size = 100 } = {}): File {
	const made = new File([new Uint8Array(HEADS[kind])], name, { type: kind === 'jpeg' ? 'image/jpeg' : 'application/pdf' });
	Object.defineProperty(made, 'size', { value: size });
	return made;
}

export const choose = (input: Element, ...files: File[]) => fireEvent.change(input, { target: { files } });
