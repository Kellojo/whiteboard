<h1 align="center">🧑‍🎨 Whiteboard</h1>

<p align="center">
  <a href="#-quick-start">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png">
      <img alt="A homelab architecture diagram on a Whiteboard board, with another person's cursor and selection visible" src="docs/screenshots/hero-light.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <b>Self-hosted, real-time collaborative whiteboards, built on Excalidraw.</b><br>
  Live multiplayer · folders · OIDC sign-in · one SQLite file · MCP server for AI assistants
</p>

<p align="center">
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-how-it-works"><b>How it works</b></a> ·
  <a href="#-configuration"><b>Configuration</b></a> ·
  <a href="#-mcp-server"><b>MCP</b></a> ·
  <a href="https://github.com/Kellojo/whiteboard/issues/new"><b>Report a bug</b></a>
</p>

<p align="center">
  <a href="https://github.com/Kellojo/whiteboard/actions/workflows/docker-image.yaml"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/Kellojo/whiteboard/docker-image.yaml?style=flat-square&label=build"></a>
  <a href="https://github.com/Kellojo/whiteboard/releases"><img alt="Release" src="https://img.shields.io/github/v/tag/Kellojo/whiteboard?style=flat-square&label=release&color=16a34a"></a>
  <a href="https://github.com/Kellojo/whiteboard/pkgs/container/whiteboard"><img alt="Docker image" src="https://img.shields.io/badge/ghcr.io-kellojo%2Fwhiteboard-2496ED?style=flat-square&logo=docker&logoColor=white"></a>
  <img alt="amd64" src="https://img.shields.io/badge/arch-amd64-44403c?style=flat-square">
  <img alt="MCP ready" src="https://img.shields.io/badge/MCP-ready-8b5cf6?style=flat-square">
</p>

<br>

## 👋 What is Whiteboard?

Whiteboard is the full [Excalidraw](https://github.com/excalidraw/excalidraw) editor as a
self-hosted, multi-user app. Everyone signed in to your server can open the same board and draw
on it at the same time, with live cursors, selections and edits.

Around the editor you get what you need to run it for real: many boards with live previews,
folders, sign-in with email or your own OIDC provider, images stored on the server, and an MCP
server so Claude and other assistants can read boards and draw diagrams on them. **It's one
container and one SQLite file.** No Redis, no Postgres, no third-party calls.

<table>
  <tr>
    <td align="center" width="25%"><h3>👥</h3><b>Live</b><br><sub>Edits, cursors and selections sync over WebSockets as you draw.</sub></td>
    <td align="center" width="25%"><h3>🪶</h3><b>Tiny</b><br><sub>One Node process and one SQLite file. Back up by copying a file.</sub></td>
    <td align="center" width="25%"><h3>🏠</h3><b>Self-contained</b><br><sub>Fonts are served locally. Nothing leaves your server.</sub></td>
    <td align="center" width="25%"><h3>🤖</h3><b>AI-ready</b><br><sub>Built-in MCP server with OAuth sign-in. Ask Claude to draw a diagram.</sub></td>
  </tr>
</table>

## 🚀 Quick start

Up and running in under a minute with the prebuilt image:

```sh
docker run -d --name whiteboard -p 3000:3000 \
  -v whiteboard-data:/data \
  -e BETTER_AUTH_SECRET="$(openssl rand -base64 32)" \
  -e BETTER_AUTH_URL=http://localhost:3000 \
  ghcr.io/kellojo/whiteboard:latest
```

Open **http://localhost:3000**, create an account and start your first board. That's it.

<details>
<summary><b>Docker Compose</b></summary>

<br>

```yaml
services:
  whiteboard:
    image: ghcr.io/kellojo/whiteboard:latest
    container_name: whiteboard
    restart: unless-stopped
    ports:
      - '3000:3000'
    environment:
      - BETTER_AUTH_SECRET=replace-with-a-long-random-secret # openssl rand -base64 32
      - BETTER_AUTH_URL=https://whiteboard.example.com
    volumes:
      - whiteboard-data:/data

volumes:
  whiteboard-data:
```

</details>

<details>
<summary><b>From source</b></summary>

<br>

Needs Node 22 or newer and pnpm.

```sh
pnpm install
pnpm dev                    # http://localhost:5173, WebSockets included
# or
pnpm build && pnpm start    # production server on :3000
```

The repository's `docker-compose.yml` builds the image from source instead of pulling it.

</details>

> [!IMPORTANT]
> The image runs as a non-root user. If you bind-mount a host folder at `/data` instead of using
> a named volume, make sure that user can write to it.

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>✏️ The full Excalidraw editor</h3>
      Shapes, arrows, freehand, text, images, frames, libraries and embeds. Import and export
      standard <code>.excalidraw</code> files that round-trip with excalidraw.com.
      <br><br>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/editor-dark.png">
        <img alt="A sign-up flowchart drawn in the Excalidraw editor" src="docs/screenshots/editor-light.png">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h3>👥 Real-time multiplayer</h3>
      Live cursors, selections and edits for everyone on the board. Connections recover on
      their own, and edits made while offline are merged back in.
      <br><br>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png">
        <img alt="A board with another person's named cursor and selection" src="docs/screenshots/hero-light.png">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🗂️ Boards with live previews</h3>
      Every board at a glance, with a preview that follows the theme. Search, rename,
      duplicate and delete from the overview.
      <br><br>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/boards-dark.png">
        <img alt="The boards overview with folders and board previews" src="docs/screenshots/boards-light.png">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h3>📁 Folders</h3>
      Group boards in folders: drag a board onto one, or use <b>Move to</b> in its menu. Each
      folder has its own search.
      <br><br>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/folder-dark.png">
        <img alt="A folder with four boards" src="docs/screenshots/folder-light.png">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🔐 Sign-in your way</h3>
      Email and password, OIDC single sign-on (Pocket ID, Authentik, Keycloak, …), or both.
      Turn off sign-up once your accounts exist.
    </td>
    <td width="50%" valign="top">
      <h3>🤖 MCP built in</h3>
      AI assistants sign in with OAuth, then read boards and draw on them. Their edits appear
      live for everyone viewing. One command connects Claude Code.
    </td>
  </tr>
</table>

**And more:**

- 🖼️ **Images on the server.** Stored once per board. Large drops and pastes are downscaled
  in the browser instead of being rejected.
- 🗺️ **Maps.** From the toolbar's "More tools" menu, search a place and frame it. A *live map*
  stays sharp as you zoom in, down to street level, with your notes and arrows on top; a *map
  image* is a snapshot you can crop and export. Map tiles and place search come from
  OpenStreetMap. Live maps are drawn in the browser, so image exports and board previews show
  only their frame.
- 🔗 **Share by link.** Copy a board's URL and send it to anyone with an account.
- 🌗 **Light and dark mode.**
- 🧹 **Self-maintaining.** Database migrations run on startup.
- 🩺 **Health check.** The container checks itself against `/api/health`.

## 🧠 How it works

```mermaid
flowchart LR
    subgraph Whiteboard["Whiteboard (one Node process)"]
        direction TB
        R["Board rooms<br/><sub>authoritative scene per open board</sub>"]
        DB[("SQLite<br/><sub>boards · images · users</sub>")]
        M["MCP server<br/><sub>/api/mcp</sub>"]
        A["Auth<br/><sub>Better Auth · OAuth 2.1</sub>"]
        R -- "debounced save" --> DB
        M --> R
        A --> DB
    end
    B1["Browser"] <-- "WebSocket<br/>/api/collab/:id" --> R
    B2["Browser"] <-- "WebSocket" --> R
    AI["Claude & other<br/>MCP clients"] -- "HTTP + OAuth" --> M
```

### Sync

Each open board is a **room** on the server (`src/lib/server/collab/rooms.ts`) that holds the
authoritative elements.

- **Clients** send the elements whose `version` changed, and merge incoming ones with
  Excalidraw's `reconcileElements`.
- **The server** keeps the higher version (ties go to the lower `versionNonce`, Excalidraw's
  own rule), relays the change to everyone else, and saves to SQLite after a short debounce.
- **On reconnect** the server sends the full scene, and the client sends back anything newer it
  made while offline.

### Transport

A WebSocket at `/api/collab/<boardId>`. adapter-node has no WebSocket support, so production
runs `server.js`, which wraps the SvelteKit handler and routes upgrades. In dev a Vite plugin
does the same. Images go over plain HTTP (`/api/boards/<id>/files`), and other clients fetch
them on demand.

### Access model

Every signed-in user can see and edit every board, so the server is one shared workspace.
Control who gets in through sign-up settings or your OIDC provider.

### Storage

- **One SQLite file**, `DATA_DIR/whiteboard.db`, holds everything: boards, images and users.
- **Back it up** with `sqlite3 whiteboard.db ".backup backup.db"`, or stop the container and copy
  the file (with its `-wal` file, if there is one).
- Numbered SQL migrations in `migrations/` are applied on startup.

## 🔧 Configuration

All settings are environment variables.

| Variable                     | Default                    | Notes                                                                                |
| ---------------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `BETTER_AUTH_SECRET`         | –                          | **Required in production.** Signs sessions. Generate with `openssl rand -base64 32` |
| `BETTER_AUTH_URL`            | `http://localhost:3000`    | Public URL. Sign-in and the MCP server's OAuth metadata use it                       |
| `ORIGIN`                     | –                          | Alternative to `BETTER_AUTH_URL`                                                     |
| `DATA_DIR`                   | `data` (`/data` in Docker) | Where `whiteboard.db` lives                                                          |
| `AUTH_ENABLE_EMAIL_PASSWORD` | `true`                     | Allow email and password sign-in                                                     |
| `AUTH_ENABLE_SIGNUP`         | `true`                     | Allow new email and password accounts. Turn off after creating yours                 |
| `OIDC_PROVIDERS_JSON`        | –                          | JSON array of OIDC providers ([below](#oidc))                                        |
| `BODY_SIZE_LIMIT`            | `64M`                      | Largest request body (image uploads, imports)                                        |
| `PORT` / `HOST`              | `3000` / `0.0.0.0`         | Listen address                                                                       |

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

- **Redirect URL:** set the provider's to `https://<your-domain>/api/auth/callback/<providerId>`.
- **Optional per provider:** `scopes` (default `openid profile email`), `pkce` (default `true`),
  or explicit `authorizationUrl` / `tokenUrl` / `userInfoUrl` instead of `discoveryUrl`.
- **SSO only:** set `AUTH_ENABLE_EMAIL_PASSWORD=false`.

### Reverse proxy

> [!IMPORTANT]
> Your proxy must forward **WebSocket upgrades** for `/api/collab/*`. Without them boards load
> but don't sync. With Nginx:
> `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";`
> (Caddy does this on its own.)

- Set `BETTER_AUTH_URL` (or `ORIGIN`) to the public URL.
- Pass `/.well-known/*` through to the app, so MCP clients can discover its OAuth endpoints.

## 🤖 MCP server

Whiteboard is an [MCP](https://modelcontextprotocol.io) server at `/api/mcp` (Streamable HTTP,
stateless), so AI assistants can read your boards and draw diagrams on them.

```sh
claude mcp add --transport http whiteboard https://whiteboard.example.com/api/mcp
```

- **Sign-in:** MCP clients use OAuth 2.1 with dynamic client registration, PKCE and rotating
  refresh tokens. The first time a client connects, your browser opens Whiteboard, where you
  sign in and approve it. It then acts as you. See and disconnect approved apps under
  **Connected apps** in the account menu.
- **Live edits:** tools edit boards through their live room, so changes merge and broadcast
  like a person's. Anyone looking at the board sees the diagram appear.

| Tool              | What it does                                                   |
| ----------------- | -------------------------------------------------------------- |
| `list_boards`     | List boards, most recently edited first, by folder or name     |
| `list_folders`    | List folders and how many boards each holds                    |
| `get_board`       | Read a board's elements                                        |
| `get_image`       | Look at an image on a board                                    |
| `create_board`    | Create a board, optionally in a folder and with elements on it |
| `rename_board`    | Rename a board                                                 |
| `move_board`      | Move a board into or out of a folder                           |
| `create_folder`   | Create a folder                                                |
| `add_elements`    | Draw shapes, text, arrows, images, embeds and frames           |
| `update_elements` | Move, resize, restyle, re-label, link, crop or re-frame        |
| `delete_elements` | Delete elements, along with their labels                       |

Assistants can place images from a public URL, base64 data or SVG markup they write (up to
4 MB, the same limit the board has for people). The server downloads URL images itself and
refuses private and loopback addresses, so a board can't be used to reach your internal network.
Embeds play live for the sites Excalidraw allows (YouTube, Vimeo, Figma, X, GitHub gists, …).

## ⬆️ Upgrading from 1.x

2.0 is a rewrite on Excalidraw with a new storage format. Boards from 1.x (`.whiteboards/*.json`)
aren't migrated, and data now lives in `/data` instead of `/app/.whiteboards`. Mount a new
volume at `/data`, and keep the old folder if you still want those boards.

## 📦 Releases

| Tag                  | Published when                                                       |
| -------------------- | -------------------------------------------------------------------- |
| `:latest`, `:v2.1.0` | a version tag is pushed (`git tag v2.1.0 && git push origin v2.1.0`) |

The workflow is `.github/workflows/docker-image.yaml`. On a tag it also sets `package.json`'s
version, so the MCP server reports the matching version.

## 💻 Development

<p>
  <img alt="SvelteKit" src="https://img.shields.io/badge/SvelteKit-FF3E00?style=flat-square&logo=svelte&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white">
  <img alt="Excalidraw" src="https://img.shields.io/badge/Excalidraw-6965DB?style=flat-square">
  <img alt="Better Auth" src="https://img.shields.io/badge/Better%20Auth-1c1917?style=flat-square">
  <img alt="shadcn-svelte" src="https://img.shields.io/badge/shadcn--svelte-1c1917?style=flat-square">
</p>

```sh
pnpm dev     # dev server on :5173, WebSockets included
pnpm check   # svelte-check and TypeScript
pnpm test    # unit tests
pnpm build && pnpm start   # production server on :3000
```

- The app shell is SvelteKit 2 and Svelte 5. Excalidraw (React) is mounted as an island on the
  board page (`src/lib/board/BoardApp.tsx`).
- Migrations are numbered SQL files in `migrations/` and are applied at startup. To change the
  schema, add the next file; don't edit an applied one.
- Server code lives in `src/lib/server/`:
  - `collab/`: board rooms and the WebSocket upgrade handler
  - `boards/`: boards, folders and image files
  - `auth/`: Better Auth and OIDC providers
  - `mcp/`: the MCP server, and `elements.ts`, which builds Excalidraw elements server-side
  - `oauth/`: OAuth for MCP
  - `db/`: the database and migrations
- Screenshots in `docs/screenshots/` come from a local instance with demo data, in light and
  dark mode. GitHub shows the one that matches the reader's theme.

## 🤝 Contributing

Bug reports, ideas and pull requests are welcome. [Open an issue](https://github.com/Kellojo/whiteboard/issues/new)
to report a bug or suggest a feature, and run `pnpm check` and `pnpm test` before sending a PR.

<p align="center">
  <sub>If Whiteboard keeps your team drawing, consider giving it a ⭐</sub>
</p>
