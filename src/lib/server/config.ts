import path from 'node:path';
import { z } from 'zod';

const flag = (defaultValue: boolean) =>
	z
		.string()
		.optional()
		.transform((value) =>
			value === undefined || value === ''
				? defaultValue
				: !['0', 'false', 'no', 'off'].includes(value.toLowerCase())
		);

const schema = z.object({
	NODE_ENV: z.string().default('development'),
	/** Where the SQLite database lives. */
	DATA_DIR: z.string().default('data'),
	BETTER_AUTH_SECRET: z.string().optional(),
	BETTER_AUTH_URL: z.string().optional(),
	ORIGIN: z.string().optional(),
	AUTH_ENABLE_EMAIL_PASSWORD: flag(true),
	/** Allow new accounts via email/password. Existing users can still sign in when off. */
	AUTH_ENABLE_SIGNUP: flag(true),
	/** JSON array of generic OIDC providers, see README. */
	OIDC_PROVIDERS_JSON: z.string().optional()
});

const parsed = schema.parse(process.env);

const isBuild = process.env.npm_lifecycle_event === 'build';

function resolveSecret(): string {
	if (parsed.BETTER_AUTH_SECRET) return parsed.BETTER_AUTH_SECRET;
	if (isBuild) return 'build-only-secret';
	if (parsed.NODE_ENV === 'production') {
		throw new Error('BETTER_AUTH_SECRET must be set in production.');
	}
	return 'local-dev-secret-change-me';
}

export const config = {
	...parsed,
	DATABASE_PATH: path.resolve(parsed.DATA_DIR, 'whiteboard.db'),
	authSecret: resolveSecret(),
	baseUrl: parsed.BETTER_AUTH_URL || parsed.ORIGIN || 'http://localhost:3000'
};
