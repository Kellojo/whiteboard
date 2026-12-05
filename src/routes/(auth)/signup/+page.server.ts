import { redirect } from '@sveltejs/kit';
import { authConfig } from '$lib/server/auth/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	if (!authConfig.signup && authConfig.oidcProviders.length === 0) redirect(303, '/login');
};
