import { defineConfig } from '@playwright/test';

declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  testDir: 'tests/e2e',
  reporter: 'list',
  webServer: { command: 'pnpm preview --port 4173', port: 4173, reuseExistingServer: true },
  use: {
    baseURL: 'http://localhost:4173',
    // 本地可用 PW_CHANNEL=chrome 直接使用已安装的 Chrome
    channel: process.env.PW_CHANNEL,
  },
});
