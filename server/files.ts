import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, stat, unlink } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { DB } from './db.ts'

export const MAX_MB = +(process.env.MAX_FILE_MB ?? 25), ORG_GB = +(process.env.ORG_STORAGE_GB ?? 5)
// Hanya jenis ini dipaparkan dalam browser. Yang lain, termasuk SVG dan HTML, sentiasa dimuat turun.
const INLINE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' }
export const mimeOf = (name: string) => INLINE[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
export const cleanName = (s: string) => (s.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(-180)
export class TooBig extends Error {}

export function store(dir = process.env.FILES_DIR ?? '.data/files') {
  const at = (key: string) => join(dir, key)
  return {
    // Tulis terus ke disk supaya fail besar tak penuhkan memori.
    async save(body: ReadableStream<any>) {
      await mkdir(dir, { recursive: true }); const key = randomBytes(16).toString('hex'); let size = 0
      const count = new Transform({ transform(b, _e, cb) { size += b.length; if (size > MAX_MB * 1048576) cb(new TooBig()); else cb(null, b) } })
      try { await pipeline(Readable.fromWeb(body as any), count, createWriteStream(at(key), { flags: 'wx' })) } catch (e) { await unlink(at(key)).catch(() => {}); throw e }
      return { key, size }
    },
    open: async (key: string) => { await stat(at(key)); return Readable.toWeb(createReadStream(at(key))) as unknown as ReadableStream },
    remove: (key: string) => unlink(at(key)).catch(e => { if (e.code !== 'ENOENT') throw e }),
    // Trigger database memasukkan kunci ke `trash` bila fail, kerja atau project dipadam.
    async sweep(db: DB) { for (const { key } of await db.q('SELECT key FROM trash LIMIT 500')) { await this.remove(key); await db.q('DELETE FROM trash WHERE key=$1', [key]) } },
  }
}
export type Store = ReturnType<typeof store>
