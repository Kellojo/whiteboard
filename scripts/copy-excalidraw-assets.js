// Copies Excalidraw's font files into static/ so boards render without
// reaching out to a public CDN (useful for offline / homelab installs).
// The app points window.EXCALIDRAW_ASSET_PATH at /excalidraw-assets/.
import { cp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
// The package's default export resolves to dist/prod/index.js; fonts live next to it.
const source = join(dirname(require.resolve('@excalidraw/excalidraw')), 'fonts');
const target = join(process.cwd(), 'static', 'excalidraw-assets', 'fonts');

await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
console.log('Copied Excalidraw fonts to static/excalidraw-assets/fonts');
