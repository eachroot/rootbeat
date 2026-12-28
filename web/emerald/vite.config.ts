import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json'

export default defineConfig({
  define: {
    __BUILD_VERSION__: JSON.stringify(pkg.version),
    __BUILD_GIT_HASH__: JSON.stringify('EachRoot'),
  },
  plugins: [vue(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    fs: { allow: [import.meta.dirname, import.meta.dirname + '/../shared'] },
    proxy: {
      '/api': { target: process.env.ROOTBEAT_HUB || 'http://127.0.0.1:28081', changeOrigin: true, ws: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 650,
    rollupOptions: { output: { manualChunks: {
      'vue-vendor': ['vue', 'vue-router', 'pinia'],
      'echarts': ['echarts', 'vue-echarts'],
      'reka-ui': ['reka-ui'],
      'vueuse': ['@vueuse/core'],
    }}},
  },
})
