import tailwindcss from '@tailwindcss/postcss';
import vinext from 'vinext';
import { defineConfig } from 'vite';

import local from './wrangler.local.json';

const localBindingConfig = {
  main: 'vinext/server/fetch-handler',
  compatibility_date: local.compatibility_date,
  compatibility_flags: local.compatibility_flags,
  d1_databases: local.d1_databases,
  r2_buckets: local.r2_buckets,
};

export default defineConfig(async () => {
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= 'false';
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= 'false';
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/logs';
  process.env.MINIFLARE_REGISTRY_PATH ??= '.wrangler/registry';

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import('@cloudflare/vite-plugin');

  return {
    // react-data-grid uses light-dark(); preserve it through Vite 8 CSS output.
    build: { cssTarget: 'esnext' },
    css: { postcss: { plugins: [tailwindcss()] } },
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});
