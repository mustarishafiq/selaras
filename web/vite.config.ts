import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Senarai fail build dimasukkan ke dalam service worker, jadi setiap versi baru dikesan oleh pelayar.
const sw = (): Plugin => ({
  name: 'selaras-sw', apply: 'build', closeBundle() {
    const out = join(import.meta.dirname, 'dist'), files = ['/', '/icon.svg', ...readdirSync(join(out, 'assets')).filter(f => /\.(js|css)$/.test(f) || /latin-wdth.*woff2$/.test(f)).map(f => '/assets/' + f)]
    const src = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8'), v = createHash('sha256').update(src + readFileSync(join(out, 'index.html'), 'utf8') + files.join()).digest('hex').slice(0, 12)
    writeFileSync(join(out, 'sw.js'), src.replace("'selaras-__V__'", `'selaras-${v}'`).replace('= __FILES__', '= ' + JSON.stringify(files)))
  },
})
export default defineConfig({ plugins: [react(), sw()], server: { proxy: { '/api': 'http://localhost:8787' } } })
