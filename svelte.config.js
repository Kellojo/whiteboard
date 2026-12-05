import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	compilerOptions: {
		// Force runes mode for the project, except for libraries.
		runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
	},
	kit: {
		adapter: adapter(),
		// The OAuth token endpoints take form posts from other apps' servers, so the
		// cross-site form check lives in hooks.server.ts, with those exempt.
		csrf: { trustedOrigins: ['*'] },
		typescript: {
			// The Excalidraw island is React (.tsx); type-check it with the rest.
			config: (tsconfig) => {
				tsconfig.include.push('../src/**/*.tsx');
			}
		}
	}
};

export default config;
