import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const COBALT = '#2447f5';
const CHALK = '#eceff2';

// base './' keeps asset paths relative, so the build works from a GitHub Pages sub-path.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // A new version waits for the user to tap Reload (never in the middle of a workout).
      registerType: 'prompt',
      pwaAssets: { config: true, overrideManifestIcons: true, injectThemeColor: false },
      manifest: {
        id: './',
        name: 'RunBoy: treadmill coach',
        short_name: 'RunBoy',
        description: 'Treadmill training plan that adapts to how each session felt.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: COBALT,
        theme_color: CHALK,
      },
      workbox: {
        // Everything the app needs offline. Splash screens are fetched once by iOS, not cached here;
        // .woff fonts are only a fallback for browsers without woff2.
        globPatterns: ['**/*.{js,css,html,woff2}', 'favicon.ico', 'icon.svg', 'pwa-*.png', 'maskable-*.png', 'apple-touch-icon-*.png'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
