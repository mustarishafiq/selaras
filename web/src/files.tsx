import { useEffect, useRef, useState } from 'react'
import { Download, LoaderCircle, Paperclip, ShieldAlert, Trash2, UploadCloud, X } from 'lucide-react'
import { T, TS } from './i18n.ts'
import { ask } from './controls.tsx'
import { ShareFile } from './guest.tsx'
import { act, me, qc, toast } from './lib.ts'

export const size = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`
const TONE: Record<string, string> = { pdf: '#C8371A', doc: '#0B739C', docx: '#0B739C', xls: '#176B41', xlsx: '#176B41', csv: '#176B41', ppt: '#B4550A', pptx: '#B4550A', zip: '#54637A' }
const ext = (n: string) => n.includes('.') ? n.split('.').pop()!.toLowerCase().slice(0, 4) : 'fail'
export const Badge = ({ name }: { name: string }) => <span className="ext" style={{ background: TONE[ext(name)] ?? '#5347D9' }}>{ext(name).toUpperCase()}</span>

export const fits = (list: File[]) => { const mb = me().max_mb, big = list.find(f => f.size > mb * 1048576); if (big) toast(T('{0} melebihi had {1} MB', big.name, mb), true); return list.filter(f => f.size <= mb * 1048576) }
export const send = (to: string, f: File, tick: (n: number) => void) => new Promise<any>(done => {
  // XHR kerana fetch tak beri kemajuan muat naik.
  const x = new XMLHttpRequest(); x.open('POST', `/api/${to}/files?name=${encodeURIComponent(f.name)}`); x.setRequestHeader('content-type', 'application/octet-stream')
  x.upload.onprogress = e => tick(e.loaded / (e.total || 1))
  x.onload = () => { if (x.status < 300) return done(JSON.parse(x.responseText)); let m = ''; try { m = JSON.parse(x.responseText).error } catch { /* bukan JSON */ } toast(m ? TS(m) : T('Muat naik gagal. Semak internet anda dan cuba lagi.'), true); done(null) }
  x.onerror = () => { toast(T('Muat naik gagal. Semak internet anda dan cuba lagi.'), true); done(null) }
  x.send(f)
})
export async function upload(iid: number, list: File[], show: (s: { name: string; n: number } | null) => void = () => {}) {
  let ok = 0
  for (const f of list) { show({ name: f.name, n: 0 }); if (await send(`items/${iid}`, f, n => show({ name: f.name, n }))) ok++ }
  show(null); if (ok === list.length && ok) toast(T('{0} fail dilampirkan', ok)); await qc.invalidateQueries(); return ok === list.length
}
export function Files({ i, write, manage, share }: { i: any; write: boolean; manage: boolean; share?: boolean }) {
  const [up, setUp] = useState<{ name: string; n: number } | null>(null), [over, setOver] = useState(false), box = useRef<HTMLInputElement>(null)
  const add = async (l: File[]) => { const f = fits(l); if (f.length && !up) await upload(i.id, f, setUp) }, ref = useRef(add); ref.current = add
  useEffect(() => {
    if (!write) return
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files'); let out = 0
    const dragover = (e: DragEvent) => { if (has(e)) { e.preventDefault(); clearTimeout(out); out = window.setTimeout(() => setOver(false), 200); setOver(true) } }
    const drop = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(false); ref.current([...e.dataTransfer!.files]) } }
    // Excel menampal teks bersama gambar; dalam kes itu biarkan teks sahaja yang masuk.
    const paste = (e: ClipboardEvent) => { const d = e.clipboardData; if (d?.files.length && !d.types.includes('text/plain')) { e.preventDefault(); ref.current([...d.files]) } }
    document.addEventListener('dragover', dragover); document.addEventListener('drop', drop); document.addEventListener('paste', paste)
    return () => { clearTimeout(out); document.removeEventListener('dragover', dragover); document.removeEventListener('drop', drop); document.removeEventListener('paste', paste) }
  }, [write])
  if (!write && !i.files.length) return null
  return <section className={'files' + (over ? ' over' : '')}><h3>{T('Fail')} {i.files.length > 0 && <small>{i.files.length}</small>}</h3>
    {i.files.length > 0 && <ul>{i.files.map((f: any) => { const url = `/api/files/${f.id}`, shut = f.scan === 'bad' ? 'bad' : f.scan === 'wait' && me().scan ? 'wait' : '', pic = !shut && f.mime.startsWith('image/'); return <li key={f.id} className={shut}>
      {shut ? <span className="fshut" title={f.name}><span className="thumb">{shut === 'bad' ? <ShieldAlert /> : <LoaderCircle className="spin" />}</span><span className="fname">{f.name}</span></span> : <a href={url} target="_blank" rel="noreferrer" title={f.name}><span className="thumb">{pic ? <img src={url} alt="" loading="lazy" /> : <Badge name={f.name} />}</span><span className="fname">{f.name}</span></a>}
      <div><small>{shut === 'bad' ? T('Virus dikesan') : shut ? T('Sedang disemak') : <>{size(f.size)}{f.by_name && `, ${f.by_name}`}</>}</small>{share && !shut && <ShareFile f={f} />}{!shut && <a className="icon" href={url + '?download=1'} download aria-label={T('Muat turun {0}', f.name)}><Download /></a>}{write && (manage || f.user_id === me().id) && <button className="icon" aria-label={T('Padam fail {0}', f.name)} onClick={async () => { if (await ask(T('Padam fail ini?'), T('Padam'), f.name)) act('DELETE', `/files/${f.id}`) }}><Trash2 /></button>}</div></li> })}</ul>}
    {write && <button type="button" className="drop" disabled={!!up} onClick={() => box.current!.click()}>{up ? <><i style={{ width: `${up.n * 100}%` }} /><span>{up.n >= 1 && me().scan ? T('Menyemak virus dalam {0}', up.name) : T('Muat naik {0}', up.name)}</span></> : over ? <><UploadCloud /><span>{T('Lepaskan fail di sini')}</span></> : <><UploadCloud /><span><b>{T('Tambah fail')}</b><small>{T('Seret, tampal atau pilih fail. Had {0} MB setiap satu.', me().max_mb)}</small></span></>}</button>}
    <input ref={box} type="file" multiple hidden onChange={e => { add([...e.target.files!]); e.target.value = '' }} /></section>
}
// Pilih fail sebelum kerja wujud (borang permohonan dan kerja baru).
export function PickFiles({ files, set }: { files: File[]; set: (f: File[]) => void }) {
  const box = useRef<HTMLInputElement>(null)
  return <div className="picks">{files.map((f, n) => <span className="chip" key={n}><Badge name={f.name} /><span>{f.name}</span><button type="button" className="icon" aria-label={T('Buang {0}', f.name)} onClick={() => set(files.filter((_, k) => k !== n))}><X /></button></span>)}
    <button type="button" className="btn ghost" onClick={() => box.current!.click()}><Paperclip size={17} />{T('Tambah fail')}</button><input ref={box} type="file" multiple hidden onChange={e => { set([...files, ...fits([...e.target.files!])]); e.target.value = '' }} /></div>
}
