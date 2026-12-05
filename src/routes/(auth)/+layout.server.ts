import { authConfig } from '$lib/server/auth/index.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => ({ authConfig });
