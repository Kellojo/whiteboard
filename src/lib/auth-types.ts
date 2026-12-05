/** What the sign-in pages know about the enabled sign-in methods (shared with the server). */
export interface AuthConfig {
	passwordLogin: boolean;
	signup: boolean;
	oidcProviders: { providerId: string; name: string }[];
}
