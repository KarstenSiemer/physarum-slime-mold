// The configuration of app.spec.ts (lattice.gpu.test.ts has its own, research/vitest.config.ts): the options of the e2e
// tests, this folder as the only project, and no retry. The server serves the built site of this checkout, or of the
// checkout in SITE.
import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import base from '../../playwright.config';

const server = base.webServer;
if (!server || Array.isArray(server)) throw new Error('playwright.config.ts has one web server');

export default defineConfig({
  ...base,
  testDir: '.',
  projects: [{ name: 'start-scene', testDir: '.', testMatch: 'app.spec.ts' }],
  retries: 0,
  reporter: 'list',
  webServer: { ...server, cwd: process.env.SITE ?? fileURLToPath(new URL('../..', import.meta.url)) },
});
