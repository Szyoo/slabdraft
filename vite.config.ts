import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 打包为单个 HTML 文件，可离线直接打开
export default defineConfig({
  plugins: [svelte(), tailwindcss(), viteSingleFile()],
});
