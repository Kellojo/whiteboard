/**
 * Adds our own entries to Excalidraw's "More tools" dropdown in the toolbar (the
 * one with frame, embed and laser). Excalidraw 0.18 has no API for that menu, so
 * the items are added to its DOM whenever it opens, with Excalidraw's own classes
 * so they look and behave like the built-in ones.
 */

export interface ToolsMenuItem {
	label: string;
	/** Trusted SVG markup (our own icons). */
	icon: string;
	onSelect: () => void;
}

const MENU = '.App-toolbar__extra-tools-dropdown';
const TRIGGER = '.App-toolbar__extra-tools-trigger';
const MARK = 'data-board-tool';

function button(item: ToolsMenuItem, close: () => void): HTMLButtonElement {
	const el = document.createElement('button');
	el.type = 'button';
	el.className = 'dropdown-menu-item dropdown-menu-item-base';
	el.setAttribute(MARK, '');
	el.title = item.label;
	const icon = document.createElement('div');
	icon.className = 'dropdown-menu-item__icon';
	icon.innerHTML = item.icon;
	const text = document.createElement('div');
	text.className = 'dropdown-menu-item__text';
	text.textContent = item.label;
	el.append(icon, text);
	el.addEventListener('click', () => {
		close();
		item.onSelect();
	});
	return el;
}

export function addToolsMenuItems(host: HTMLElement, items: ToolsMenuItem[]): () => void {
	// The trigger toggles the menu; clicking it is how Excalidraw's own items close it too.
	const close = () => host.querySelector<HTMLElement>(TRIGGER)?.click();

	const inject = () => {
		const menu = host.querySelector(MENU);
		if (!menu || menu.querySelector(`[${MARK}]`)) return;
		// After the built-in tools, before the "Generate" section.
		const anchor = menu.querySelector('[data-testid="toolbar-laser"]');
		const nodes = items.map((item) => button(item, close));
		if (anchor) anchor.after(...nodes);
		else menu.prepend(...nodes);
	};

	const observer = new MutationObserver(inject);
	observer.observe(host, { childList: true, subtree: true });
	return () => observer.disconnect();
}
