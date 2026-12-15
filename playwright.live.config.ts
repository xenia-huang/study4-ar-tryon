import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4174', viewport: { width: 1440, height: 900 } },
  webServer: { command: 'mkdir -p .site && ln -sfn ../dist .site/study4-ar-tryon && python3 -m http.server 4174 --bind 127.0.0.1 -d .site', url: 'http://127.0.0.1:4174/study4-ar-tryon/solo.html', reuseExistingServer: false, timeout: 60000 },
});
