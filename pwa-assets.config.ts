/**
 * App icons and iPhone splash screens, generated from public/icon.svg at build time
 * (@vite-pwa/assets-generator). Splash screens: cobalt with the icon in the middle.
 */
import { combinePresetAndAppleSplashScreens, defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

const COBALT = '#2447f5';

// iPhones that run iOS 17 or later (the screen wake lock needs iOS 16.4+).
const IPHONES = [
  'iPhone 17 Pro Max', 'iPhone 17 Pro', 'iPhone Air', 'iPhone 17',
  'iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 16 Plus', 'iPhone 16', 'iPhone 16e',
  'iPhone 15 Pro Max', 'iPhone 15 Pro', 'iPhone 15 Plus', 'iPhone 15',
  'iPhone 14 Pro Max', 'iPhone 14 Pro', 'iPhone 14 Plus', 'iPhone 14',
  'iPhone 13 Pro Max', 'iPhone 13 Pro', 'iPhone 13', 'iPhone 13 mini',
  'iPhone 12 Pro Max', 'iPhone 12 Pro', 'iPhone 12', 'iPhone 12 mini',
  'iPhone 11 Pro Max', 'iPhone 11 Pro', 'iPhone 11',
  'iPhone XS Max', 'iPhone XS', 'iPhone XR', 'iPhone SE 4.7"',
] as const;

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: combinePresetAndAppleSplashScreens(
    {
      ...minimal2023Preset,
      // The icon is full-bleed cobalt already, so the home-screen icon needs no extra frame.
      apple: { sizes: [180], padding: 0, resizeOptions: { background: COBALT, fit: 'contain' } },
      maskable: { sizes: [512], padding: 0.15, resizeOptions: { background: COBALT, fit: 'contain' } },
    },
    {
      padding: 0.35,
      resizeOptions: { background: COBALT, fit: 'contain' },
      darkResizeOptions: { background: COBALT, fit: 'contain' },
      linkMediaOptions: { log: false, addMediaScreen: true, basePath: './', xhtml: false },
    },
    [...IPHONES],
  ),
  images: ['public/icon.svg'],
});
