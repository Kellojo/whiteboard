import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/index.js';
import {
	approveAuthorization,
	checkAuthorizeRequest,
	identityFromAccessToken,
	isAllowedRedirectUri
} from './index.js';
import { consumeCode, deleteGrant, issueTokens, registerClient, rotateRefreshToken } from './store.js';

const ORIGIN = 'http://localhost:5173';
const verifier = 'a'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');

describe('MCP OAuth', () => {
	let db: Db;
	beforeEach(() => {
		db = openDatabase(':memory:');
		db.exec(`CREATE TABLE IF NOT EXISTS "user" (id TEXT PRIMARY KEY, name TEXT NOT NULL)`);
		db.prepare('INSERT INTO "user" (id, name) VALUES (?, ?)').run('u1', 'Ada');
	});

	const authorize = () => {
		const client = registerClient(db, { name: 'Claude', redirectUris: ['http://localhost:3333/cb'] });
		const params = new URLSearchParams({
			client_id: client.id,
			redirect_uri: 'http://localhost:3333/cb',
			response_type: 'code',
			code_challenge: challenge,
			code_challenge_method: 'S256',
			state: 'xyz'
		});
		const check = checkAuthorizeRequest(db, params, ORIGIN);
		if (!check.ok) throw new Error('check failed');
		const redirect = new URL(approveAuthorization(db, 'u1', check.request, ORIGIN));
		return { client, redirect };
	};

	it('issues a single-use code that becomes tokens acting as the user', () => {
		const { client, redirect } = authorize();
		expect(redirect.searchParams.get('state')).toBe('xyz');
		const code = redirect.searchParams.get('code')!;
		const grant = consumeCode(db, code)!;
		expect(grant.client_id).toBe(client.id);
		expect(consumeCode(db, code)).toBeUndefined();
		const tokens = issueTokens(db, grant.grant_id);
		expect(identityFromAccessToken(db, tokens.accessToken)).toEqual({ userId: 'u1', name: 'Ada' });
	});

	it('rotates refresh tokens and revokes everything when one is reused', () => {
		const { client, redirect } = authorize();
		const grant = consumeCode(db, redirect.searchParams.get('code')!)!;
		const first = issueTokens(db, grant.grant_id);
		const second = rotateRefreshToken(db, first.refreshToken, client.id)!;
		expect(second.accessToken).not.toBe(first.accessToken);
		expect(rotateRefreshToken(db, first.refreshToken, client.id)).toBeUndefined();
		expect(identityFromAccessToken(db, second.accessToken)).toBeNull();
	});

	it('stops working once the user disconnects the app', () => {
		const { redirect } = authorize();
		const grant = consumeCode(db, redirect.searchParams.get('code')!)!;
		const tokens = issueTokens(db, grant.grant_id);
		expect(deleteGrant(db, 'u1', grant.grant_id)).toBe(true);
		expect(identityFromAccessToken(db, tokens.accessToken)).toBeNull();
	});

	it('refuses unregistered redirects and unsafe schemes', () => {
		const client = registerClient(db, { name: 'X', redirectUris: ['https://app.example/cb'] });
		const check = checkAuthorizeRequest(
			db,
			new URLSearchParams({ client_id: client.id, redirect_uri: 'https://evil.example/cb' }),
			ORIGIN
		);
		expect(check).toMatchObject({ ok: false, fatal: true });
		expect(isAllowedRedirectUri('http://evil.example/cb')).toBe(false);
		expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
		expect(isAllowedRedirectUri('http://127.0.0.1:9999/cb')).toBe(true);
	});
});
