// Production entry point. adapter-node's own `build/index.js` has no WebSocket
// support, so this wraps its request handler in an HTTP server and routes
// /api/collab/* upgrades to the collab socket the app registers on startup.
import { createServer } from 'node:http';

// adapter-node rejects bodies over 512K by default, too small for pasted images
// and board imports. Must be set before the handler module reads it.
process.env.BODY_SIZE_LIMIT ??= '64M';
const { handler } = await import('./build/handler.js');

const collab = globalThis.__whiteboardCollab;
if (!collab) throw new Error('Collab socket handler was not registered by the app');

const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 3000);

const server = createServer((req, res) => {
	handler(req, res, () => {
		res.statusCode = 404;
		res.end('Not found');
	});
});

server.on('upgrade', (req, socket, head) => {
	if (req.url?.startsWith('/api/collab/')) {
		void collab.handleUpgrade(req, socket, head);
	} else {
		socket.destroy();
	}
});

server.listen(port, host, () => {
	console.log(`Listening on http://${host}:${port}`);
});

let shuttingDown = false;
function shutdown(signal) {
	if (shuttingDown) return;
	shuttingDown = true;
	console.log(`${signal} received, saving open boards`);
	try {
		collab.flush();
	} catch (error) {
		console.error('Failed to save boards on shutdown', error);
	}
	server.close(() => process.exit(0));
	// Open WebSockets keep close() waiting; don't hang the container stop.
	setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
