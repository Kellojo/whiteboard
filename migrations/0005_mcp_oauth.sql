-- OAuth 2.1 for the MCP server (/api/mcp), so MCP clients such as Claude Code can sign in.
--
-- oauth_clients: clients from dynamic client registration (RFC 7591); all public (PKCE,
--   no secret). redirect_uris is a JSON array. approved_at is set once someone approves
--   the client; registrations nobody approved are purged after a day.
-- oauth_grants:  one per user and client they approved ("connected apps"). Deleting it
--   signs the client out: its codes and tokens go with it.
-- oauth_codes:   single-use authorization codes (stored as SHA-256), valid for minutes.
-- oauth_tokens:  access and refresh tokens (stored as SHA-256). Refresh tokens rotate.
CREATE TABLE oauth_clients (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	redirect_uris TEXT NOT NULL,
	client_uri TEXT,
	created_at INTEGER NOT NULL,
	approved_at INTEGER
);

CREATE TABLE oauth_grants (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	client_id TEXT NOT NULL REFERENCES oauth_clients (id) ON DELETE CASCADE,
	created_at INTEGER NOT NULL,
	last_used_at INTEGER,
	UNIQUE (user_id, client_id)
);

CREATE TABLE oauth_codes (
	code_hash TEXT PRIMARY KEY,
	grant_id TEXT NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
	redirect_uri TEXT NOT NULL,
	code_challenge TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE TABLE oauth_tokens (
	token_hash TEXT PRIMARY KEY,
	kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
	grant_id TEXT NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
	expires_at INTEGER NOT NULL,
	created_at INTEGER NOT NULL,
	used_at INTEGER
);

CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);
