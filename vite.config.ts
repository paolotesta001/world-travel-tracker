import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set by the GitHub Pages workflow to "/<repo-name>/".
// Locally it defaults to "./" so the build also works from any sub-folder.
const base = process.env.BASE_PATH || './';
const pwa = process.env.VITE_PWA !== 'false';

export default defineConfig({
  base,
  plugins: [
    react(),
    pwa &&
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        includeAssets: ['icons/*.png', 'icons/*.svg'],
        manifest: {
          name: 'Atlas — World Travel Tracker',
          short_name: 'Atlas',
          description: 'Your personal interactive atlas of every trip.',
          start_url: '.',
          scope: '.',
          display: 'standalone',
          orientation: 'any',
          background_color: '#07090d',
          theme_color: '#07090d',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Core app, fonts and geographic data are precached so the app works fully offline.
          globPatterns: ['**/*.{js,css,html,woff2,svg,json,tsv}', 'icons/*.png'],
          globIgnores: ['splash/**', 'textures/**'],
          // Globe textures are cached the first time they are used.
          runtimeCaching: [
            {
              urlPattern: /\/textures\//,
              handler: 'CacheFirst',
              options: { cacheName: 'globe-textures', expiration: { maxEntries: 12 } },
            },
          ],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: 'index.html',
        },
      }),
  ].filter(Boolean),
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1600,
  },
});
