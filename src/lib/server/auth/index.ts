import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { genericOAuth } from 'better-auth/plugins';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import type { AuthConfig } from '$lib/auth-types.js';
import { oidcConfigs, oidcProviders } from './oidc.js';

function createAuth() {
	const trustedOrigins = [
		config.BETTER_AUTH_URL,
		config.ORIGIN,
		'http://localhost:3000',
		'http://localhost:5173'
	].filter((origin): origin is string => Boolean(origin));

	return betterAuth({
		database: getDb(),
		secret: config.authSecret,
		baseURL: config.baseUrl,
		trustedOrigins,
		emailAndPassword: {
			enabled: config.AUTH_ENABLE_EMAIL_PASSWORD,
			disableSignUp: !config.AUTH_ENABLE_SIGNUP
		},
		plugins: oidcConfigs.length > 0 ? [genericOAuth({ config: oidcConfigs })] : []
	});
}

export type Auth = ReturnType<typeof createAuth>;
export type SessionUser = Auth['$Infer']['Session']['user'];

const store = globalThis as { __whiteboardAuth?: Promise<Auth> };

/** better-auth creates its own tables on first use, so the instance is async. */
export function getAuth(): Promise<Auth> {
	if (!store.__whiteboardAuth) {
		store.__whiteboardAuth = (async () => {
			const auth = createAuth();
			const { runMigrations } = await getMigrations(auth.options);
			await runMigrations();
			return auth;
		})().catch((error) => {
			store.__whiteboardAuth = undefined;
			throw error;
		});
	}
	return store.__whiteboardAuth;
}

/** What the sign-in pages need to know about the enabled methods. */
export const authConfig: AuthConfig = {
	passwordLogin: config.AUTH_ENABLE_EMAIL_PASSWORD,
	signup: config.AUTH_ENABLE_EMAIL_PASSWORD && config.AUTH_ENABLE_SIGNUP,
	oidcProviders
};
