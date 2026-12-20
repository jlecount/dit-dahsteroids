import { defineConfig } from 'vitest/config';
import { playerNewsBuildCheck } from './src/news/playerNewsBuildCheck';

export default defineConfig({
  base: './',
  plugins: [playerNewsBuildCheck()],
  build: {
    rollupOptions: {
      input: { main: 'index.html', admin: 'admin.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,mjs}'],
    environment: 'node',
  },
});
