import { exportToBlob, restoreElements } from '@excalidraw/excalidraw';
import type { NonDeletedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';

// Fonts are served from our own origin (scripts/copy-excalidraw-assets.js).
window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';

export interface ThumbnailScene {
	elements: readonly NonDeletedExcalidrawElement[];
	files: BinaryFiles;
	background: string;
}

/**
 * Renders the board's preview for the boards overview, one per theme, and uploads
 * both. Dark uses Excalidraw's own dark export, which keeps images (photos,
 * screenshots) as they are instead of inverting them. Throws when it fails.
 */
export async function uploadThumbnails(boardId: string, scene: ThumbnailScene): Promise<void> {
	if (scene.elements.length === 0) return;
	for (const theme of ['light', 'dark'] as const) {
		const blob = await exportToBlob({
			elements: scene.elements,
			files: scene.files,
			// Transparent, so the preview sits on the card.
			appState: {
				exportBackground: false,
				viewBackgroundColor: scene.background,
				exportWithDarkMode: theme === 'dark'
			},
			mimeType: 'image/webp',
			quality: 0.8,
			exportPadding: 10,
			maxWidthOrHeight: 640
		});
		const res = await fetch(`/api/boards/${boardId}/thumbnail?theme=${theme}`, {
			method: 'PUT',
			headers: { 'Content-Type': blob.type || 'image/webp' },
			body: blob
		});
		if (!res.ok) throw new Error(`Thumbnail upload failed (${res.status})`);
	}
}

/**
 * Renders a board's preview from its saved scene, for boards changed without
 * anyone rendering one (e.g. created or edited through MCP).
 */
export async function refreshThumbnails(boardId: string): Promise<void> {
	const res = await fetch(`/api/boards/${boardId}/export`);
	if (!res.ok) throw new Error(`Board could not be loaded (${res.status})`);
	const data = (await res.json()) as {
		elements: NonDeletedExcalidrawElement[];
		appState?: { viewBackgroundColor?: string };
		files?: BinaryFiles;
	};
	await uploadThumbnails(boardId, {
		// Fills in anything a server-built element leaves out, like the board page does.
		elements: restoreElements(data.elements, null),
		files: data.files ?? {},
		background: data.appState?.viewBackgroundColor ?? '#ffffff'
	});
}
