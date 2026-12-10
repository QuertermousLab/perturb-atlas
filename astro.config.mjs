// @ts-check
import { defineConfig } from 'astro/config';

// Served by GitHub Pages as a project site of the QuertermousLab organization, under the lab's domain.
export default defineConfig({
  site: 'https://quertermouslab.stanford.edu',
  base: '/perturb-atlas',
  trailingSlash: 'always',
  vite: { build: { assetsInlineLimit: 0 } },
  server: { port: Number(process.env.PORT) || 4322, host: true },
});
