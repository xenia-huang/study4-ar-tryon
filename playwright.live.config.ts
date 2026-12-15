import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120000,
  use: { baseURL: 'http://127.0.0.1:4174', viewport: { width: 1440, height: 900 } },
  webServer: { command: 'npx vite preview --host 127.0.0.1 --port 4174', url: 'http://127.0.0.1:4174/study4-ar-tryon/solo.html', reuseExistingServer: false, timeout: 60000 },
});
