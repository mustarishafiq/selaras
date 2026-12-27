// Semakan virus dengan ClamAV (clamd). Hidup bila CLAMAV diisi: laluan socket, atau host:port.
import { connect } from 'node:net'
import type { DB } from './db.ts'
import type { Store } from './files.ts'
import { owners } from './billing.ts'

export class Down extends Error {}
export const VIRUS = (name: string) => `Virus dikesan dalam ${name}. Fail tidak disimpan.`
// Satu sambungan untuk satu arahan. Badan dihantar sebagai blok: panjang 4 bait, kemudian data, dan 0 di hujung.
function talk(addr: string, cmd: string, body?: AsyncIterable<Uint8Array>, wait = 60_000) {
  return new Promise<string>((done, no) => {
    const tcp = /^\[?([^\]/]+)\]?:(\d+)$/.exec(addr), s = tcp ? connect(+tcp[2], tcp[1]) : connect(addr); let out = '', over = false
    const end = (e?: Error) => { if (over) return; over = true; const r = out.replace(/\0/g, '').trim(); s.destroy(); r ? done(r) : no(e ?? new Down('ClamAV menutup sambungan')) }
    s.setTimeout(wait, () => end(new Down('ClamAV tidak menjawab'))); s.on('error', e => end(new Down(e.message))); s.on('close', () => end())
    s.on('data', b => { out += b; if (out.includes('\0')) end() })
    s.on('connect', async () => {
      try {
        s.write(`z${cmd}\0`); if (!body) return
        for await (const b of body) { if (over) return; const n = Buffer.alloc(4); n.writeUInt32BE(b.length); s.write(n); if (!s.write(b) && !over) await new Promise<void>(r => { const f = () => { s.off('drain', f); s.off('close', f); r() }; s.on('drain', f); s.on('close', f) }) }
        if (!over) s.write(Buffer.alloc(4))
      } catch (e: any) { if (!over) { over = true; s.destroy(); no(e) } }
    })
  })
}

export function createScan(db: DB, files: Store, { addr = process.env.CLAMAV ?? '', call = talk } = {}) {
  let busy = false, lost = 0
  // null bermaksud bersih; teks ialah nama virus. Ralat sambungan dilempar sebagai Down.
  const check = async (key: string) => {
    const r = await call(addr, 'INSTREAM', await files.open(key) as any), bad = /^stream: (.+) FOUND$/.exec(r)
    if (bad) return bad[1]; if (r === 'stream: OK') return null; throw new Error(r)
  }
  return {
    on: !!addr, check,
    async status() {
      const [n] = await db.q(`SELECT count(*) FILTER(WHERE scan IS NULL OR scan='wait')::int wait,count(*) FILTER(WHERE scan='bad')::int bad FROM files`)
      if (!addr) return { on: false, ok: false, engine: '', signed: null, ...n }
      const v = await call(addr, 'VERSION', undefined, 5000).catch(() => ''), [engine, , date] = v.split('/'), at = Date.parse(date ?? '')
      return { on: true, ok: !!v, engine, signed: Number.isNaN(at) ? null : at, ...n }
    },
    // Fail yang dimuat naik semasa ClamAV tidak menjawab, dan fail lama dari sebelum ia dihidupkan.
    async tick(now = Date.now()) {
      if (!addr || busy) return; busy = true
      try {
        for (const f of await db.q(`SELECT f.id,f.key,f.name,f.item_id,f.user_id,p.org_id FROM files f LEFT JOIN items i ON i.id=f.item_id LEFT JOIN docs d ON d.id=f.doc_id JOIN projects p ON p.id=coalesce(i.project_id,d.project_id) WHERE f.scan IS NULL OR f.scan='wait' ORDER BY f.scan IS NULL,f.scanned_at NULLS FIRST,f.id LIMIT 100`)) {
          let virus: string | null = null
          try { virus = await check(f.key) } catch (e: any) {
            if (e instanceof Down) { console.error('ClamAV:', e.message); lost ||= now; if (now - lost > 10 * 60_000) for (const o of await owners(db)) if (o.org_id) await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) VALUES($1,$2,'security','ClamAV tidak menjawab. Fail baru menunggu untuk disemak','/pemilik/pelan',$3) ON CONFLICT(dedupe) DO NOTHING`, [o.org_id, o.id, `clam:${o.id}:${new Date(now).toISOString().slice(0, 10)}`]); return }
            if (e?.code !== 'ENOENT') { console.error(`Scan of file ${f.id} failed: ${e?.message}`); await db.q('UPDATE files SET scanned_at=now() WHERE id=$1', [f.id]); continue }
          }
          lost = 0
          await db.tx(async t => {
            if (!(await t.q(`UPDATE files SET scan=$2,virus=$3,scanned_at=now() WHERE id=$1 AND (scan IS NULL OR scan='wait') RETURNING 1`, [f.id, virus ? 'bad' : 'ok', virus])).length || !virus) return
            await t.q(`INSERT INTO notifications(org_id,user_id,item_id,kind,text,dedupe) SELECT org_id,user_id,$2,'security',$3,'virus:'||$4::text||':'||user_id FROM memberships WHERE org_id=$1 AND (role='admin' OR user_id=$5) ON CONFLICT(dedupe) DO NOTHING`, [f.org_id, f.item_id, `Virus dikesan dalam ${f.name}. Fail itu dikunci`, f.id, f.user_id])
          })
        }
      } finally { busy = false }
    },
  }
}
export type Scan = ReturnType<typeof createScan>
