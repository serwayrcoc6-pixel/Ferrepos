import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { mailMiddleware } from './server/node-mail.mjs'
import { VitePWA } from 'vite-plugin-pwa'

const changelogFile = new URL('./src/changelog.json', import.meta.url)

const changelogAsset: Plugin = {
  name: 'ferrepos-changelog',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/changelog.json')) {
        next()
        return
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(readFileSync(changelogFile))
    })
  },
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'changelog.json',
      source: readFileSync(changelogFile, 'utf8'),
    })
  },
}

const mailRelay: Plugin = {
  name: 'ferrepos-mail',
  configureServer(server) { server.middlewares.use(mailMiddleware) },
  configurePreviewServer(server) { server.middlewares.use(mailMiddleware) },
}

export default defineConfig({
  plugins: [
    mailRelay,
    changelogAsset,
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
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2,json}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ferrepos-navigations',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 * 30 },
              precacheFallback: { fallbackURL: '/index.html' },
            },
          },
        ],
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
