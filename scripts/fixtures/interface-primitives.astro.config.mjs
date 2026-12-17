import node from '@astrojs/node';
import { defineConfig } from 'astro/config';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const coverageSourceMaps = process.env.COVERAGE_SOURCE_MAPS === '1';

export default defineConfig({
  adapter: node({ mode: 'standalone' }),
  outDir: '../../../.astro/interface-primitives-fixture',
  output: 'server',
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  vite: {
    build: {
      sourcemap: coverageSourceMaps,
    },
  },
});
