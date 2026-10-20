import { defineConfig } from 'vitest/config';
import { existsSync } from 'node:fs';
import base from './vitest.config';
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/live/**/*.live.test.ts'],
    maxWorkers: 1,
    fileParallelism: false,
    testTimeout: 90000,
  },
});
