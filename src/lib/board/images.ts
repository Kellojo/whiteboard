/**
 * Excalidraw rejects images over 4 MB after its own resize (which only shrinks
 * images larger than 1440px, and never re-encodes smaller ones). Big screenshots,
 * PNG exports and photos would fail with "File is too big". We intercept dropped
 * and pasted images that are over the limit, shrink and re-encode them in the
 * browser, then hand Excalidraw the smaller file.
 */

/** Files above this get shrunk: under Excalidraw's 4 MB MAX_ALLOWED_FILE_BYTES, with margin. */
const OPTIMIZE_ABOVE_BYTES = 3.5 * 1024 * 1024;
/** Excalidraw's own resize target (DEFAULT_MAX_IMAGE_WIDTH_OR_HEIGHT). */
const MAX_DIMENSION = 1440;
/** Vector, so there's nothing to rasterize-and-shrink. */
const SKIP_TYPES = new Set(['image/svg+xml']);

const REPROCESSED = Symbol('whiteboard:reprocessed');
type Tagged<E extends Event = Event> = E & { [REPROCESSED]?: true };

function needsShrinking(file: File): boolean {
	return file.type.startsWith('image/') && !SKIP_TYPES.has(file.type) && file.size > OPTIMIZE_ABOVE_BYTES;
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Downscale to at most MAX_DIMENSION and re-encode as WebP (keeps transparency),
 * falling back to JPEG where the browser can't encode WebP. Quality, then size,
 * steps down until the result fits. Returns the original file if decoding fails.
 */
export async function shrinkImage(file: File): Promise<File> {
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file);
	} catch {
		return file;
	}
	try {
		let scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement('canvas');
		const ctx = canvas.getContext('2d');
		if (!ctx) return file;

		for (let attempt = 0; attempt < 6; attempt++) {
			canvas.width = Math.max(1, Math.round(bitmap.width * scale));
			canvas.height = Math.max(1, Math.round(bitmap.height * scale));
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

			for (const quality of [0.9, 0.8, 0.7]) {
				let blob = await encode(canvas, 'image/webp', quality);
				// Browsers without a WebP encoder silently return PNG.
				if (blob && blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', quality);
				if (blob && blob.size <= OPTIMIZE_ABOVE_BYTES) {
					const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
					const name = file.name.replace(/\.[^.]+$/, '') || 'image';
					return new File([blob], `${name}.${ext}`, { type: blob.type });
				}
			}
			scale *= 0.75;
		}
		return file;
	} finally {
		bitmap.close();
	}
}

/** Copies a DataTransfer, swapping each oversized image for its shrunk version. */
async function rebuild(source: DataTransfer): Promise<DataTransfer> {
	const out = new DataTransfer();
	for (const file of Array.from(source.files)) {
		out.items.add(needsShrinking(file) ? await shrinkImage(file) : file);
	}
	return out;
}

function hasOversized(data: DataTransfer | null): data is DataTransfer {
	return !!data && Array.from(data.files).some(needsShrinking);
}

/**
 * Installs the drop/paste interception on the board. Oversized images are held
 * back, shrunk, and re-dispatched as an equivalent event Excalidraw handles as usual.
 */
export function handleLargeImages(
	target: HTMLElement,
	hooks: { onStart?: () => void; onDone?: () => void; onError?: (message: string) => void } = {}
): () => void {
	const onDrop = (event: DragEvent) => {
		if ((event as Tagged)[REPROCESSED] || !hasOversized(event.dataTransfer)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const { clientX, clientY } = event;
		const origin = event.target as Element;
		hooks.onStart?.();
		void rebuild(event.dataTransfer)
			.then((dataTransfer) => {
				const next = new DragEvent('drop', {
					bubbles: true,
					cancelable: true,
					clientX,
					clientY,
					dataTransfer
				}) as Tagged;
				next[REPROCESSED] = true;
				origin.dispatchEvent(next);
			})
			.finally(() => hooks.onDone?.());
	};

	const onPaste = (event: ClipboardEvent) => {
		if ((event as Tagged)[REPROCESSED] || !hasOversized(event.clipboardData)) return;
		// Only for pastes aimed at the board, not at an input in a dialog.
		const origin = event.target instanceof Element ? event.target : null;
		if (origin?.closest('input, textarea, [contenteditable="true"]')) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		hooks.onStart?.();
		void rebuild(event.clipboardData)
			.then((clipboardData) => {
				const next = new ClipboardEvent('paste', {
					bubbles: true,
					cancelable: true,
					clipboardData
				}) as Tagged<ClipboardEvent>;
				next[REPROCESSED] = true;
				// Some browsers drop clipboardData on synthetic paste events.
				if (!next.clipboardData?.files.length) {
					hooks.onError?.('Your browser blocked the pasted image. Drag it onto the board instead.');
					return;
				}
				(origin ?? document).dispatchEvent(next);
			})
			.finally(() => hooks.onDone?.());
	};

	// Capture phase, so we run before Excalidraw's own listeners.
	target.addEventListener('drop', onDrop, true);
	window.addEventListener('paste', onPaste, true);
	return () => {
		target.removeEventListener('drop', onDrop, true);
		window.removeEventListener('paste', onPaste, true);
	};
}
