import type { Attachment } from 'svelte/attachments';

/** DataTransfer type a dragged board card carries (its id), for folder drop targets. */
export const BOARD_DRAG_TYPE = 'application/x-whiteboard-board';

const carriesBoard = (event: DragEvent) =>
	event.dataTransfer?.types.includes(BOARD_DRAG_TYPE) ?? false;

/**
 * Makes an element accept dragged board cards. `onover` reports whether a board is
 * hovering over it (for highlighting); `ondrop` receives the board's id.
 */
export function dropTarget(handlers: {
	onover: (over: boolean) => void;
	ondrop: (boardId: string) => void;
}): Attachment<HTMLElement> {
	return (node) => {
		// dragenter/dragleave also fire for children; count them so the highlight doesn't flicker.
		let depth = 0;
		const enter = (event: DragEvent) => {
			if (!carriesBoard(event)) return;
			event.preventDefault();
			if (depth++ === 0) handlers.onover(true);
		};
		const over = (event: DragEvent) => {
			if (!carriesBoard(event)) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
		};
		const leave = (event: DragEvent) => {
			if (!carriesBoard(event)) return;
			if (--depth <= 0) {
				depth = 0;
				handlers.onover(false);
			}
		};
		const drop = (event: DragEvent) => {
			if (!carriesBoard(event)) return;
			event.preventDefault();
			depth = 0;
			handlers.onover(false);
			const id = event.dataTransfer?.getData(BOARD_DRAG_TYPE);
			if (id) handlers.ondrop(id);
		};
		node.addEventListener('dragenter', enter);
		node.addEventListener('dragover', over);
		node.addEventListener('dragleave', leave);
		node.addEventListener('drop', drop);
		return () => {
			node.removeEventListener('dragenter', enter);
			node.removeEventListener('dragover', over);
			node.removeEventListener('dragleave', leave);
			node.removeEventListener('drop', drop);
		};
	};
}
