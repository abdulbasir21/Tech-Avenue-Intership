import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    testTimeout: 150000,
    hookTimeout: 150000,
    fileParallelism: false,
  },
});
