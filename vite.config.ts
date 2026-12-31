import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { mailMiddleware } from './server/node-mail.mjs'
import { VitePWA } from 'vite-plugin-pwa'

const mailRelay: Plugin = {
  name: 'ferrepos-mail',
  configureServer(server) { server.middlewares.use(mailMiddleware) },
  configurePreviewServer(server) { server.middlewares.use(mailMiddleware) },
}

export default defineConfig({
  plugins: [
    mailRelay,
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'FerrePOS',
        short_name: 'FerrePOS',
        description: 'Punto de venta e inventario para ferretería. Funciona sin internet.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#07090d',
        theme_color: '#07090d',
        categories: ['business', 'productivity'],
        icons: [
          {
            src: '/pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: false,
        clientsClaim: false,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 4177,
  },
  preview: {
    host: '127.0.0.1',
    port: 4178,
  },
})
