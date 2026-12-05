import type { GenericOAuthConfig } from 'better-auth/plugins';
import { z } from 'zod';
import { createLogger } from '../logger.js';
import { config } from '../config.js';

const log = createLogger('auth');

const providerSchema = z.object({
	providerId: z.string().trim().min(1),
	name: z.string().optional(),
	discoveryUrl: z.string().optional(),
	authorizationUrl: z.string().optional(),
	tokenUrl: z.string().optional(),
	userInfoUrl: z.string().optional(),
	clientId: z.string().trim().min(1),
	clientSecret: z.string().optional(),

	scopes: z.array(z.string()).optional(),
	pkce: z.boolean().optional()
});

type ProviderInput = z.infer<typeof providerSchema>;

export interface OidcProviderSummary {
	providerId: string;
	name: string;
}

function parseProviders(raw: string | undefined): ProviderInput[] {
	if (!raw) return [];
	try {
		const parsed = z.array(z.unknown()).parse(JSON.parse(raw));
		return parsed.flatMap((entry, index) => {
			const result = providerSchema.safeParse(entry);
			if (!result.success) {
				log.warn(`Ignoring invalid OIDC provider at index ${index}`);
				return [];
			}
			return [result.data];
		});
	} catch {
		log.warn('OIDC_PROVIDERS_JSON is not a valid JSON array; OIDC sign-in is disabled');
		return [];
	}
}

const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

function toGenericOAuthConfig(provider: ProviderInput): GenericOAuthConfig {
	return {
		providerId: provider.providerId,
		name: provider.name,
		discoveryUrl: provider.discoveryUrl,
		authorizationUrl: provider.authorizationUrl,
		tokenUrl: provider.tokenUrl,
		userInfoUrl: provider.userInfoUrl,
		clientId: provider.clientId,
		clientSecret: provider.clientSecret,
		scopes: provider.scopes ?? ['openid', 'profile', 'email'],
		pkce: provider.pkce ?? true,
		mapProfileToUser: (profile) => ({
			name:
				str(profile.name) ?? str(profile.preferred_username) ?? str(profile.email) ?? 'OIDC user',
			email: str(profile.email),
			emailVerified: typeof profile.email_verified === 'boolean' ? profile.email_verified : false,
			image: str(profile.picture)
		})
	};
}

const providers = parseProviders(config.OIDC_PROVIDERS_JSON);

export const oidcProviders: OidcProviderSummary[] = providers.map((p) => ({
	providerId: p.providerId,
	name: p.name?.trim() || p.providerId
}));

export const oidcConfigs: GenericOAuthConfig[] = providers.map(toGenericOAuthConfig);
