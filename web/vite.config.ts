import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * Strip `crossorigin` from same-origin built module/stylesheet tags so
 * cookie-authenticated preview proxies never drop credentials on asset fetches.
 */
function sameOriginAssetsPlugin(): Plugin {
  return {
    name: 'kiranapulse-same-origin-assets',
    enforce: 'post',
    transformIndexHtml(html) {
      return html.replace(
        /(<(?:script|link)\b[^>]*?)\s+crossorigin(?:="[^"]*")?([^>]*?(?:src|href)="\.\/assets\/)/gi,
        '$1$2',
      )
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), sameOriginAssetsPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  optimizeDeps: {
    exclude: ['@litert-lm/core'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8765',
        changeOrigin: true,
      },
    },
  },
})
