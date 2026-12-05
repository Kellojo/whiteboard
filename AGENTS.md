# AGENTS.md

## Hard rules

- Keep the codebase clean and well-architected; be conservative with bigger changes.
- Package manager is **pnpm**. Don't use npm/yarn.
- Never import `$lib/server/*` from client code. Shared types live in client-safe modules (`$lib/boards.ts`, `$lib/collab/protocol.ts`, `$lib/auth-types.ts`).

## Stack

SvelteKit 2 + Svelte 5 (runes forced for project files), Tailwind 4 + shadcn-svelte (components copied into `src/lib/components/ui`), better-sqlite3, better-auth, Excalidraw 0.18 (React island), `ws`, adapter-node.

## Commands

- `pnpm check`: svelte-kit sync + svelte-check (also type-checks `.tsx`). Run after changes.
- `pnpm test`: vitest unit tests (`src/**/*.spec.ts`).
- `pnpm dev` / `pnpm build` / `pnpm start` (production entry is `server.js`, not `build/index.js`).

## Architecture

- `server.js` wraps `build/handler.js` in an HTTP server and routes `/api/collab/*` WebSocket upgrades to the handler that `src/hooks.server.ts` registers on `globalThis.__whiteboardCollab`. In dev, the Vite plugin in `vite.config.ts` loads `src/lib/server/collab/upgrade.ts` via `ssrLoadModule`.
- Process-wide singletons (DB, auth, room registry, WebSocket server) live on `globalThis` so dev HMR and the socket handler share them.
- Collab: `src/lib/server/collab/rooms.ts` (authoritative scene per open board, version-based merge, debounced save) ⇄ `src/lib/board/sync.ts` (client: diff by element version, `reconcileElements` for incoming). Wire protocol: `src/lib/collab/protocol.ts`.
- MCP: `src/routes/api/mcp` → `src/lib/server/mcp/server.ts` (tools; edits go through `registry().withRoom` so they broadcast live) and `elements.ts` (builds Excalidraw elements server-side). OAuth for it: `src/lib/server/oauth/`, consent page `src/routes/oauth/authorize`. CSRF form check is in `hooks.server.ts` (SvelteKit's is off) with the OAuth token endpoints exempt.
- DB: numbered SQL migrations in `migrations/` applied at startup. Add the next `NNNN_name.sql`; never edit an applied one. better-auth creates its own tables at startup (`getMigrations`).
- Env is parsed with zod in `src/lib/server/config.ts`. Read env through `config`.
- Excalidraw fonts are copied into `static/excalidraw-assets` by `scripts/copy-excalidraw-assets.js` (runs before dev/build; gitignored).
- Keep `README.md` in sync when env vars, volumes or deployment change.
