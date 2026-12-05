# Whiteboard

Self-hosted, real-time collaborative whiteboards built on [Excalidraw](https://github.com/excalidraw/excalidraw). Run it as a single Docker container in your homelab: boards live in one SQLite file, everyone signed in to your server can draw on the same board at the same time.

## ✨ Features

- ✏️ The full Excalidraw editor: shapes, arrows, freehand, text, images, frames, libraries, embeds
- 👥 Real-time multiplayer: live cursors, selections and edits, with automatic reconnect and offline edits merged back in
- 🗂️ Multiple boards with live previews, search, rename, duplicate and delete
- 🔗 Share a board by copying its link
- 📦 Import and export standard `.excalidraw` files (round-trips with excalidraw.com)
- 🖼️ Images stored on the server, deduplicated per board; large drops and pastes are downscaled in the browser instead of rejected
- 📁 Folders to group boards: drag a board onto a folder or use **Move to** in its menu
- 🤖 MCP server: AI assistants such as Claude can read boards and draw diagrams on them, live, after you approve them (OAuth)
- 🔐 Email/password and OIDC sign-in (Better Auth)
- 🌗 Light and dark mode
- 🏠 Fully self-contained: fonts are served locally, no third-party calls

## 🏠 Self-hosting

```yaml
services:
  whiteboard:
    image: ghcr.io/kellojo/whiteboard:latest
    container_name: whiteboard
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      - BETTER_AUTH_SECRET=replace-with-a-long-random-secret
      - BETTER_AUTH_URL=https://whiteboard.example.com
    volumes:
      - ./data:/data
```

Generate a secret with `openssl rand -base64 32`.

> Reverse proxies must forward WebSocket upgrades for `/api/collab/*` (e.g. nginx: `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";`). Without them boards load but don't sync.

### Environment

| Variable                     | Default  | Description                                                                                   |
| ---------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`         | –        | **Required in production.** Signs sessions.                                                   |
| `BETTER_AUTH_URL`            | –        | Public URL of the app, e.g. `https://whiteboard.example.com`.                                 |
| `ORIGIN`                     | –        | Alternative to `BETTER_AUTH_URL` (adapter-node uses it to build request URLs behind proxies). |
| `DATA_DIR`                   | `data`   | Where `whiteboard.db` lives (`/data` in the Docker image).                                    |
| `AUTH_ENABLE_EMAIL_PASSWORD` | `true`   | Allow email/password sign-in.                                                                 |
| `AUTH_ENABLE_SIGNUP`         | `true`   | Allow new email/password accounts. Turn off after creating yours.                             |
| `OIDC_PROVIDERS_JSON`        | –        | JSON array of OIDC providers (below).                                                         |
| `BODY_SIZE_LIMIT`            | `64M`    | Max request body (image uploads, imports).                                                    |
| `PORT` / `HOST`              | `3000`   | Listen address.                                                                               |

### OIDC

```sh
OIDC_PROVIDERS_JSON='[
  {
    "providerId": "authentik",
    "name": "Authentik",
    "discoveryUrl": "https://auth.example.com/application/o/whiteboard/.well-known/openid-configuration",
    "clientId": "your-client-id",
    "clientSecret": "your-client-secret"
  }
]'
```

Set the provider's redirect URL to `https://<your-domain>/api/auth/callback/<providerId>`. Optional per provider: `scopes` (default `openid profile email`), `pkce` (default `true`), or explicit `authorizationUrl` / `tokenUrl` / `userInfoUrl` instead of `discoveryUrl`.

### Access model

Every signed-in user can see and edit every board, so the server is a shared workspace. Control who gets in through sign-up settings or your OIDC provider.

### MCP server

Whiteboard is an MCP server at `https://<your-domain>/api/mcp` (Streamable HTTP). MCP clients sign in with OAuth: the first time, the client opens a Whiteboard page where you sign in and approve it, and it then acts as you. For Claude Code:

```sh
claude mcp add --transport http whiteboard https://<your-domain>/api/mcp
```

The tools list, read and create boards and folders, rename and move boards, and add, change or delete shapes, text and arrows. Edits appear live for anyone viewing the board. See and disconnect approved apps under **Connected apps** in the account menu.

Set `BETTER_AUTH_URL` (or `ORIGIN`) to the public URL, since OAuth metadata advertises it, and make sure your proxy passes `/.well-known/*` through to the app.

### Backups

Everything (boards, images, users) is in `DATA_DIR/whiteboard.db`. Back it up with `sqlite3 whiteboard.db ".backup backup.db"`, or stop the container and copy the file (with its `-wal` file, if there is one).

### Upgrading from the pre-Excalidraw version

This is a rewrite on a new storage format. Boards from older versions (`.whiteboards/*.json`) aren't migrated.

## 🛠️ Development

```sh
pnpm install
pnpm dev        # http://localhost:5173 (WebSockets included)
pnpm check      # svelte-check + TypeScript
pnpm test       # unit tests
pnpm build && pnpm start   # production server on :3000
```

### How it works

- **App shell:** SvelteKit 2 + Svelte 5, Tailwind 4 and shadcn-svelte. Excalidraw (React) is mounted as an island on the board page (`src/lib/board/BoardApp.tsx`).
- **Sync:** each open board is a room on the server (`src/lib/server/collab/rooms.ts`) that holds the authoritative elements. Clients send elements whose `version` changed. The server keeps the higher version (ties go to the lower `versionNonce`, Excalidraw's own rule), relays to everyone else, and saves to SQLite after a short debounce. Clients merge incoming elements with Excalidraw's `reconcileElements`. On reconnect, the server sends the full scene and the client sends back anything newer it made while offline.
- **Transport:** a WebSocket at `/api/collab/<boardId>`. adapter-node has no WebSocket support, so production runs `server.js`, which wraps the SvelteKit handler and routes upgrades. In dev a Vite plugin does the same.
- **Images:** uploaded over HTTP (`/api/boards/<id>/files`) and fetched by other clients on demand.
- **MCP:** `/api/mcp` is a stateless MCP server (`src/lib/server/mcp/`). Tools edit boards through their live room, so changes merge and broadcast like a client's; elements are built server-side with estimated text sizes and clients fill in the rest via Excalidraw's `restoreElements`. OAuth 2.1 (dynamic client registration, PKCE, rotating refresh tokens) lives in `src/lib/server/oauth/`.
