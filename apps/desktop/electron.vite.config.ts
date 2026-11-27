import { resolve } from 'path'
import { readFileSync } from 'fs'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8'))

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('../../packages/shared/src')
      }
    },
    plugins: [react()],
    // Signalsmith Stretch turns its own code into an AudioWorklet module (Function.toString): it must reach the
    // page untouched by the dependency pre-bundling
    optimizeDeps: { exclude: ['signalsmith-stretch'] },
    css: {
      postcss: {
        plugins: []
      }
    }
  }
})
