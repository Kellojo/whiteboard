// Storage for the MCP server's OAuth (see ./index.ts). Codes and tokens are random
// 256-bit values, so a plain SHA-256 is enough to store them; the raw values only
// ever exist in responses.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ConnectedApp } from '$lib/connected-apps.js';
import type { Db } from '../db/index.js';

export const ACCESS_TOKEN_TTL_MS = 60 * 60_000;
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60_000;
export const CODE_TTL_MS = 5 * 60_000;
/** Registered clients nobody approved are dropped after this long. */
const UNUSED_CLIENT_TTL_MS = 24 * 60 * 60_000;

const ACCESS_PREFIX = 'wbat_';
const REFRESH_PREFIX = 'wbrt_';

export interface OAuthClientRow {
	id: string;
	name: string;
	redirect_uris: string;
	client_uri: string | null;
	created_at: number;
	approved_at: number | null;
}

export interface OAuthGrantRow {
	id: string;
	user_id: string;
	client_id: string;
	created_at: number;
	last_used_at: number | null;
}

const hashSecret = (raw: string) => createHash('sha256').update(raw).digest('hex');
const secret = (prefix = '') => `${prefix}${randomBytes(32).toString('base64url')}`;

export function redirectUris(client: OAuthClientRow): string[] {
	try {
		const parsed: unknown = JSON.parse(client.redirect_uris);
		return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
	} catch {
		return [];
	}
}

export function registerClient(
	db: Db,
	input: { name: string; redirectUris: string[]; clientUri?: string | null }
): OAuthClientRow {
	const id = randomUUID();
	db.prepare(
		'INSERT INTO oauth_clients (id, name, redirect_uris, client_uri, created_at) VALUES (?, ?, ?, ?, ?)'
	).run(id, input.name, JSON.stringify(input.redirectUris), input.clientUri ?? null, Date.now());
	return getClient(db, id)!;
}

export function getClient(db: Db, id: string): OAuthClientRow | undefined {
	return db.prepare('SELECT * FROM oauth_clients WHERE id = ?').get(id) as OAuthClientRow | undefined;
}

/** Registrations nobody has approved yet (the register endpoint caps these). */
export function countPendingClients(db: Db): number {
	return (
		db.prepare('SELECT COUNT(*) AS n FROM oauth_clients WHERE approved_at IS NULL').get() as {
			n: number;
		}
	).n;
}

export function findGrant(db: Db, userId: string, clientId: string): OAuthGrantRow | undefined {
	return db
		.prepare('SELECT * FROM oauth_grants WHERE user_id = ? AND client_id = ?')
		.get(userId, clientId) as OAuthGrantRow | undefined;
}

/**
 * Records that the user approved the client. Approving again starts over: the
 * old grant's tokens are dropped, so any that leaked stop working.
 */
export function approveGrant(db: Db, userId: string, clientId: string): OAuthGrantRow {
	return db.transaction(() => {
		db.prepare('DELETE FROM oauth_grants WHERE user_id = ? AND client_id = ?').run(userId, clientId);
		const id = randomUUID();
		db.prepare(
			'INSERT INTO oauth_grants (id, user_id, client_id, created_at) VALUES (?, ?, ?, ?)'
		).run(id, userId, clientId, Date.now());
		db.prepare(
			'UPDATE oauth_clients SET approved_at = ? WHERE id = ? AND approved_at IS NULL'
		).run(Date.now(), clientId);
		return db.prepare('SELECT * FROM oauth_grants WHERE id = ?').get(id) as OAuthGrantRow;
	})();
}

/** The apps a user connected, newest first. */
export function listGrants(db: Db, userId: string): ConnectedApp[] {
	return (
		db
			.prepare(
				`SELECT g.id, c.name, g.created_at, g.last_used_at FROM oauth_grants g
				 JOIN oauth_clients c ON c.id = g.client_id
				 WHERE g.user_id = ? ORDER BY g.created_at DESC`
			)
			.all(userId) as { id: string; name: string; created_at: number; last_used_at: number | null }[]
	).map((r) => ({ id: r.id, name: r.name, connectedAt: r.created_at, lastUsedAt: r.last_used_at }));
}

/** Disconnects an app: its codes and tokens are deleted with the grant. */
export function deleteGrant(db: Db, userId: string, grantId: string): boolean {
	return (
		db.prepare('DELETE FROM oauth_grants WHERE id = ? AND user_id = ?').run(grantId, userId).changes > 0
	);
}

export function createCode(
	db: Db,
	input: { grantId: string; redirectUri: string; codeChallenge: string }
): string {
	const code = secret();
	db.prepare(
		`INSERT INTO oauth_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at)
		 VALUES (?, ?, ?, ?, ?)`
	).run(hashSecret(code), input.grantId, input.redirectUri, input.codeChallenge, Date.now() + CODE_TTL_MS);
	return code;
}

export interface CodeRow {
	grant_id: string;
	client_id: string;
	redirect_uri: string;
	code_challenge: string;
	expires_at: number;
}

/** Takes a code out of storage (codes are single-use); undefined if unknown or expired. */
export function consumeCode(db: Db, code: string): CodeRow | undefined {
	return db.transaction(() => {
		const hash = hashSecret(code);
		const row = db
			.prepare(
				`SELECT c.grant_id, g.client_id, c.redirect_uri, c.code_challenge, c.expires_at
				 FROM oauth_codes c JOIN oauth_grants g ON g.id = c.grant_id WHERE c.code_hash = ?`
			)
			.get(hash) as CodeRow | undefined;
		db.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').run(hash);
		return row && row.expires_at > Date.now() ? row : undefined;
	})();
}

export interface IssuedTokens {
	accessToken: string;
	refreshToken: string;
	expiresIn: number;
}

export function issueTokens(db: Db, grantId: string): IssuedTokens {
	const now = Date.now();
	const accessToken = secret(ACCESS_PREFIX);
	const refreshToken = secret(REFRESH_PREFIX);
	const insert = db.prepare(
		'INSERT INTO oauth_tokens (token_hash, kind, grant_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
	);
	db.transaction(() => {
		insert.run(hashSecret(accessToken), 'access', grantId, now + ACCESS_TOKEN_TTL_MS, now);
		insert.run(hashSecret(refreshToken), 'refresh', grantId, now + REFRESH_TOKEN_TTL_MS, now);
	})();
	return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_TTL_MS / 1000 };
}

/**
 * Swaps a refresh token for a new pair; the old one is kept, marked used. A
 * token that was already used means it leaked (the thief or the real client got
 * there first), so the grant's tokens are all revoked and the client has to sign
 * in again. Undefined when the token is unknown, expired, used, or another client's.
 */
export function rotateRefreshToken(
	db: Db,
	refreshToken: string,
	clientId: string
): IssuedTokens | undefined {
	return db.transaction(() => {
		const hash = hashSecret(refreshToken);
		const row = db
			.prepare(
				`SELECT t.grant_id, g.client_id, t.expires_at, t.used_at FROM oauth_tokens t
				 JOIN oauth_grants g ON g.id = t.grant_id
				 WHERE t.token_hash = ? AND t.kind = 'refresh'`
			)
			.get(hash) as
			| { grant_id: string; client_id: string; expires_at: number; used_at: number | null }
			| undefined;
		if (!row || row.client_id !== clientId) return undefined;
		if (row.used_at !== null) {
			db.prepare('DELETE FROM oauth_tokens WHERE grant_id = ?').run(row.grant_id);
			return undefined;
		}
		if (row.expires_at <= Date.now()) return undefined;
		db.prepare('UPDATE oauth_tokens SET used_at = ? WHERE token_hash = ?').run(Date.now(), hash);
		return issueTokens(db, row.grant_id);
	})();
}

export function isAccessToken(raw: string): boolean {
	return raw.startsWith(ACCESS_PREFIX);
}

/** The grant behind a live access token; marks it used. */
export function resolveAccessToken(db: Db, accessToken: string): OAuthGrantRow | undefined {
	const grant = db
		.prepare(
			`SELECT g.* FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
			 WHERE t.token_hash = ? AND t.kind = 'access' AND t.expires_at > ?`
		)
		.get(hashSecret(accessToken), Date.now()) as OAuthGrantRow | undefined;
	if (grant) db.prepare('UPDATE oauth_grants SET last_used_at = ? WHERE id = ?').run(Date.now(), grant.id);
	return grant;
}

/** Revokes one token (RFC 7009): unknown tokens are not an error. */
export function revokeToken(db: Db, token: string, clientId: string): void {
	db.prepare(
		`DELETE FROM oauth_tokens WHERE token_hash = ?
		 AND grant_id IN (SELECT id FROM oauth_grants WHERE client_id = ?)`
	).run(hashSecret(token), clientId);
}

/** Drops expired codes and tokens, and registrations nobody ever approved. */
export function purgeExpired(db: Db, now = Date.now()): void {
	db.prepare('DELETE FROM oauth_codes WHERE expires_at <= ?').run(now);
	db.prepare('DELETE FROM oauth_tokens WHERE expires_at <= ?').run(now);
	db.prepare('DELETE FROM oauth_clients WHERE approved_at IS NULL AND created_at <= ?').run(
		now - UNUSED_CLIENT_TTL_MS
	);
}
