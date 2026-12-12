import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Unit tests for the plain-TypeScript composables. They import Vue and
// aws-amplify directly (no Nuxt auto-imports), so no Nuxt test environment
// is needed; the Amplify client is mocked in each test file.
export default defineConfig({
  // the lesson resolvers (amplify/data/lessons) import AppSync's runtime module
  resolve: {
    alias: { '@aws-appsync/utils': fileURLToPath(new URL('./tests/mocks/appsyncUtils.ts', import.meta.url)) },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
