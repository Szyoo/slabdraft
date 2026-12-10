import { createApp } from './app.mjs';

const port = Number(process.env.PORT ?? 8000);
const token = process.env.SLABDRAFT_SYNC_TOKEN ?? '';
if (token.length < 16) {
  console.error('缺少 SLABDRAFT_SYNC_TOKEN（至少 16 个字符）');
  process.exit(1);
}
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'https://szyoo.github.io')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

createApp({ dataDir: process.env.DATA_DIR ?? '/data', token, allowedOrigins }).listen(port, () => {
  console.log(`slabdraft-sync 监听 ${port}`);
});
