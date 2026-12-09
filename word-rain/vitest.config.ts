import { defineConfig } from 'vitest/config';

// Unit tests for the plain-TypeScript composables. They import Vue and
// aws-amplify directly (no Nuxt auto-imports), so no Nuxt test environment
// is needed; the Amplify client is mocked in each test file.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
