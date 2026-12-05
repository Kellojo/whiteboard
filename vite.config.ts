import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';

type UpgradeModule = {
	handleUpgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
	isCollabPath: (url: string | undefined) => boolean;
};

/**
 * adapter-node has no WebSocket support, so production runs through server.js,
 * which attaches the collab socket to the HTTP server. This plugin does the
 * same for the dev server, loading the handler through Vite so $lib aliases
 * and HMR work.
 */
function collabDevSocket(): Plugin {
	return {
		name: 'whiteboard-collab-dev-socket',
		configureServer(server: ViteDevServer) {
			server.httpServer?.on('upgrade', async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
				const url = req.url ?? '';
				if (!url.startsWith('/api/collab/')) return;
				try {
					const mod = (await server.ssrLoadModule(
						'/src/lib/server/collab/upgrade.ts'
					)) as UpgradeModule;
					mod.handleUpgrade(req, socket, head);
				} catch (error) {
					console.error('[collab] dev upgrade failed', error);
					socket.destroy();
				}
			});
		}
	};
}

export default defineConfig(({ mode }) => {
	if (mode !== 'test' && existsSync('.env')) process.loadEnvFile();

	return {
		plugins: [tailwindcss(), sveltekit(), collabDevSocket()],
		test: {
			include: ['src/**/*.{test,spec}.ts'],
			environment: 'node'
		}
	};
});
