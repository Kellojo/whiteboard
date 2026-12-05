import type { Auth } from '$lib/server/auth/index.js';

type Session = Auth['$Infer']['Session'];

declare global {
	namespace App {
		interface Locals {
			user: Session['user'] | null;
			session: Session['session'] | null;
		}
	}

	interface Window {
		EXCALIDRAW_ASSET_PATH?: string | string[];
	}
}

export {};
