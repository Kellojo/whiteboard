/** Only same-site paths from ?redirectTo= (never `//evil.com` or absolute URLs). */
export function safeRedirectPath(value: string | null): string {
	if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
		return '/';
	}
	return value;
}
