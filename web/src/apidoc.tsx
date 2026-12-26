// Dokumentasi API, dijana daripada shared/api.ts supaya sentiasa sama dengan server.
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, Copy, FileJson, KeyRound } from 'lucide-react'
import { Link, useSearch } from 'wouter'
import { API, EVENT_NAMES, EVENTS, HOOK, RATE, type End } from '../../shared/api.ts'
import { T, TS } from './i18n.ts'
import { toast } from './lib.ts'

const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); toast(T('Disalin')) } catch { toast(T('Tak dapat disalin. Pilih teks dan salin sendiri.'), true) } }
const Code = ({ title, text, tools }: { title: ReactNode; text: string; tools?: ReactNode }) => <figure className="ad-code"><figcaption>{title}{tools}<button className="icon" aria-label={T('Salin')} title={T('Salin')} onClick={() => copy(text)}><Copy size={16} /></button></figcaption><pre tabIndex={0}>{text}</pre></figure>
const LANGS = ['cURL', 'JavaScript', 'Python'] as const; type L = typeof LANGS[number]
const J = (x: unknown) => JSON.stringify(x, null, 2)
const fill = (p: string) => p.replace('{code}', 'WEB-12').replace('{key}', 'WEB')
function sample(l: L, e: End, base: string) {
  const url = base + fill(e.path) + (e.id === 'items-list' ? '?project=WEB&state=open' : ''), body = e.send && J(e.send)
  if (l === 'cURL') return [`curl${e.method === 'GET' ? '' : ' -X ' + e.method} "${url}"`, `  -H "Authorization: Bearer $SELARAS_KEY"`, ...(body ? [`  -H "Content-Type: application/json"`, `  -d '${body}'`] : [])].join(' \\\n')
  if (l === 'JavaScript') return `const r = await fetch("${url}", {\n${e.method === 'GET' ? '' : `  method: "${e.method}",\n`}  headers: {\n    Authorization: \`Bearer \${process.env.SELARAS_KEY}\`,${body ? '\n    "Content-Type": "application/json",' : ''}\n  },${body ? `\n  body: JSON.stringify(${body.replace(/\n/g, '\n  ')}),` : ''}\n})\nconst data = await r.json()`
  return `import os, requests\n\nr = requests.${e.method.toLowerCase()}(\n    "${url}",\n    headers={"Authorization": f"Bearer {os.environ['SELARAS_KEY']}"},${body ? `\n    json=${body.replace(/\bnull\b/g, 'None').replace(/\btrue\b/g, 'True').replace(/\n/g, '\n    ')},` : ''}\n)\ndata = r.json()`
}
const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto"

export function verify(secret, headers, rawBody) {
  const id = headers["webhook-id"], at = headers["webhook-timestamp"]
  if (Math.abs(Date.now() / 1000 - at) > 300) return false
  const key = Buffer.from(secret.replace("whsec_", ""), "base64")
  const mine = createHmac("sha256", key).update(\`\${id}.\${at}.\${rawBody}\`).digest()
  return headers["webhook-signature"].split(" ").some(s => {
    const theirs = Buffer.from(s.split(",")[1] ?? "", "base64")
    return theirs.length === mine.length && timingSafeEqual(theirs, mine)
  })
}`
const GROUPS: [string, string, string[]][] = [['kerja', T('Kerja'), ['items-list', 'items-create', 'items-get', 'items-update', 'items-delete']], ['komen', T('Komen'), ['comments-list', 'comments-create']], ['project', T('Project dan ahli'), ['projects-list', 'projects-get', 'members-list', 'me']]]
const Pars = ({ title, list }: { title: string; list: NonNullable<End['body']> }) => <div className="ad-pars"><h4>{title}</h4><dl>{list.map(p => <div key={p.name}><dt><code>{p.name}</code>{p.must && <em>{T('wajib')}</em>}<small>{p.type}</small></dt><dd>{T(p.about)}</dd></div>)}</dl></div>
export function ApiDoc() {
  const base = location.origin + '/api/v1', to = new URLSearchParams(useSearch()).get('ke'), [l, setL] = useState<L>('cURL'), [open, setOpen] = useState<string | null>('items-create')
  useEffect(() => { if (to) document.getElementById(to)?.scrollIntoView() }, [to])
  const pick = <span className="ad-l" role="group" aria-label={T('Bahasa kod')}>{LANGS.map(x => <button key={x} aria-pressed={l === x} onClick={() => setL(x)}>{x}</button>)}</span>
  const jump = (k: string) => document.getElementById(k)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' })
  return <div className="ad"><header className="page-head"><div><h1>{T('API dan webhook')}</h1><p className="muted">{T('Baca dan ubah kerja daripada sistem lain.')}</p></div><div className="acts"><a className="btn ghost" href="/api/v1/openapi.json" target="_blank" rel="noreferrer"><FileJson size={17} />OpenAPI</a><Link className="btn" href="/akaun"><KeyRound size={17} />{T('Kunci saya')}</Link></div></header>
    <nav className="ad-nav" aria-label={T('Bahagian')}>{[['mula', T('Mula')], ...GROUPS, ['webhook', 'Webhook']].map(([k, n]: any) => <button key={k} onClick={() => jump(k)}>{n}</button>)}</nav>
    <section id="mula" className="ad-two"><div className="stack"><h2>{T('Mula')}</h2><ol className="ch-steps"><li><span>{T('Buat kunci API di halaman Akaun dan simpan di tempat selamat.')}</span></li><li><span>{T('Hantar kunci itu dalam header Authorization pada setiap permintaan.')}</span></li><li><span>{T('Uji dengan contoh di sebelah. Ia menjawab dengan nama anda.')}</span></li></ol>
      <ul className="ad-rules"><li>{T('Kunci ikut akses pemiliknya. Project private yang anda tidak nampak tidak akan muncul.')}</li><li>{T('Had {0} permintaan seminit bagi setiap kunci. Lebih daripada itu, jawapannya 429 dengan Retry-After.', RATE)}</li><li>{T('Ralat datang dengan kod 4xx dan penjelasan dalam error.')}</li><li>{T('Panggil API daripada server, bukan daripada laman web, supaya kunci tidak bocor.')}</li></ul></div>
      <div className="stack"><Code title={pick} text={sample(l, API.find(e => e.id === 'me')!, base)} /><Code title={T('Contoh ralat')} text={J({ error: TS('Status "Siapp" tidak wujud. Pilihan: Baru, Sedang dibuat, Siap') })} /></div></section>
    {GROUPS.map(([k, n, ids]) => <section key={k} id={k}><h2>{n}</h2><ul className="ad-ends">{ids.map(i => API.find(e => e.id === i)!).map(e => <li key={e.id}><button aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}><span className={`ad-m ${e.method.toLowerCase()}`}>{e.method}</span><span><b>{T(e.title)}</b><code>{e.path}</code></span><ChevronDown /></button>
      {open === e.id && <div className="ad-two"><div className="stack">{e.about && <p>{T(e.about)}</p>}{e.query && <Pars title={T('Tapisan')} list={e.query} />}{e.body && <Pars title={T('Isi permintaan')} list={e.body} />}{!e.query && !e.body && !e.about && <p className="muted">{T('Tiada pilihan tambahan.')}</p>}</div><div className="stack"><Code title={pick} text={sample(l, e, base)} /><Code title={<>{T('Jawapan')} {e.code ?? 200}</>} text={J(e.back)} /></div></div>}</li>)}</ul></section>)}
    <section id="webhook" className="ad-two"><div className="stack"><h2>Webhook</h2><p>{T('Admin menambah webhook di Tetapan. Selaras kemudian menghantar POST ke alamat itu setiap kali peristiwa yang dipilih berlaku.')}</p>
      <div className="ad-pars"><h4>{T('Peristiwa')}</h4><dl>{EVENTS.map(e => <div key={e}><dt><code>{e}</code></dt><dd>{T(EVENT_NAMES[e])}</dd></div>)}</dl></div>
      <ul className="ad-rules"><li>{T('Jawab dengan kod 2xx dalam 10 saat. Kalau tidak, ia dicuba lagi 6 kali dalam masa 21 jam.')}</li><li>{T('Mesej yang sama boleh sampai dua kali atau tidak mengikut turutan. Guna webhook-id untuk mengelak ulangan, dan at untuk turutan.')}</li><li>{T('Beberapa perubahan serentak pada satu kerja dihantar sebagai satu mesej.')}</li><li>{T('Import dari fail tidak menghantar webhook.')}</li><li>{T('Webhook yang gagal selama 3 hari berturut-turut dimatikan dan admin diberitahu.')}</li></ul></div>
      <div className="stack"><Code title={T('Contoh mesej')} text={J(HOOK)} /><Code title={T('Sahkan tandatangan (Node.js)')} text={VERIFY} /><p className="muted">{T('Tandatangan ikut format Standard Webhooks, jadi pustaka sedia ada untuk bahasa lain juga boleh digunakan.')}</p></div></section>
  </div>
}
