import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, CalendarDays, Check, ClipboardPaste, FileDown, FileSpreadsheet, Undo2, UserRound } from 'lucide-react'
import { PRIORITIES } from '../../shared/templates.ts'
import { MAX_ROWS, parseCsv, readBook, SheetError, type Cell, type SheetData } from '../../shared/sheet.ts'
import { build, date, dateOrder, doneish, findHeader, guess, guessPerson, guessStatus, headers, key, locked, MAX_IMPORT, type Order, type Target } from '../../shared/import.ts'
import { T, TS } from './i18n.ts'
import { act, api, me, qc, short, toast, useGet } from './lib.ts'
import { Face, Prio, Sheet } from './ui.tsx'
import { ask, SheetFoot } from './controls.tsx'
import { Badge } from './files.tsx'
import { template } from './export.ts'
import type { Pulled, Source } from '../../shared/pull.ts'
import { Connect, SourcePick, SRC, SrcMark } from './pull.tsx'

const MAX_FILE = 20
const NAMES: [Target, string][] = [['title', 'Tajuk'], ['description', 'Penerangan'], ['status', 'Status'], ['assignee', 'Penerima tugas'], ['priority', 'Keutamaan'], ['type', 'Jenis'], ['start', 'Tarikh mula'], ['due', 'Tarikh siap'], ['points', 'Point'], ['estimate', 'Anggaran (jam)'], ['labels', 'Label'], ['sprint', 'Sprint'], ['release', 'Versi'], ['blocked', 'Tersekat'], ['code', 'Kod asal'], ['parent', 'Induk'], ['created', 'Tarikh dibuat'], ['done', 'Tarikh disiapkan']]
const MANY = ['', 'new', 'labels', 'description', 'sprint']
type Book = { name: string; sheets: SheetData[]; from?: Pulled }
// Teks yang disalin dari Excel dipisah dengan tab. Tanpa tab, setiap baris ialah satu kerja kecuali ia jelas CSV.
const paste = (s: string): Cell[][] => {
  if (s.includes('\t')) return parseCsv(s, '\t')
  const r = parseCsv(s), w = r[0]?.length ?? 0
  return w > 1 && findHeader(r) === 0 && r.every(x => x.length === w) && guessable(r[0]) ? r : s.split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, MAX_ROWS).map(x => [x])
}
const guessable = (r: Cell[]) => guess(r.map(String), [], { types: [], statuses: [], fields: [], sprints: [], releases: [], can_manage: false, modules: [] }).includes('title')

export function Import({ p, items, onClose }: { p: any; items: any[]; onClose: () => void }) {
  const { data: ms = [] } = useGet('/members'), [step, setStep] = useState(0), [book, setBook] = useState<Book | null>(null), [sheet, setSheet] = useState(0), [at, setAt] = useState(0), [map, setMap] = useState<Target[]>([]), [order, setOrder] = useState<Record<number, Order>>({})
  const [st, setSt] = useState<Record<string, number>>({}), [who, setWho] = useState<Record<string, number | null>>({}), [skipSame, setSkip] = useState(true), [busy, setBusy] = useState(false), [done, setDone] = useState<{ id: number; n: number } | null>(null)
  const [src, setSrc] = useState<Source | 'file'>('file'), top = useRef<HTMLDivElement>(null); useEffect(() => { top.current?.closest('.sheet-body')?.scrollTo(0, 0); if (step) top.current?.focus({ preventScroll: true }) }, [step, done])
  const people = useMemo(() => p.people.filter((x: any) => x.role !== 'viewer').map((x: any) => ({ ...x, email: ms.find((m: any) => m.id === x.id)?.email })), [p, ms]), have = useMemo(() => new Set<string>(items.map(i => key(i.title))), [items])
  const rows = book?.sheets[sheet]?.rows ?? [], head = useMemo(() => headers(rows, at), [rows, at]), body = useMemo(() => rows.slice(at + 1), [rows, at])
  const col = (c: number) => body.map(r => r[c] ?? null), uniq = (t: Target) => { const n = new Map<string, { v: string; n: number }>(); map.forEach((m, c) => { if (m === t) for (const v of col(c)) if (v !== null && String(v).trim()) { const k = key(v), x = n.get(k); if (x) x.n++; else n.set(k, { v: String(v).trim(), n: 1 }) } }); return [...n].sort((a, b) => b[1].n - a[1].n) }
  const load = (b: Book, s: number, h?: number) => { const r = b.sheets[s].rows, a = h ?? findHeader(r), hd = headers(r, a), bd = r.slice(a + 1); setBook(b); setSheet(s); setAt(a); setMap(guess(hd, bd, p)); setOrder(Object.fromEntries(hd.map((_, c) => [c, dateOrder(bd.map(x => x[c] ?? null)).order]))); setSt({}); setWho({}) }
  const open = (b: Book) => { const s = b.sheets.findIndex(x => x.rows.length); if (s < 0) return toast(T('Tiada kerja dalam fail ini'), true); load(b, s); setStep(1) }
  // Lajur dari sambungan terus sudah diketahui, jadi terus ke semakan.
  const pulled = (r: Pulled) => { load({ name: r.name, sheets: [{ name: '', rows: r.rows }], from: r }, 0, 0); setStep(2) }
  const pick = async (f?: File) => {
    if (!f || busy) return; if (f.size > MAX_FILE * 1048576) return toast(T('{0} melebihi had {1} MB', f.name, MAX_FILE), true)
    setBusy(true); try { open({ name: f.name, sheets: await readBook(new Uint8Array(await f.arrayBuffer())) }) } catch (e: any) { toast(e instanceof SheetError ? TS(e.message) : T('Fail ini tak dapat dibaca. Cuba simpan semula sebagai .xlsx atau .csv.'), true) } setBusy(false)
  }
  const status = useMemo(() => uniq('status'), [map, body]), persons = useMemo(() => uniq('assignee'), [map, body])
  const from = book?.from, canNew = p.can_manage && p.statuses.length < 30, lone = status.filter(([k]) => !p.statuses.some((s: any) => key(s.name) === k)), room = Math.min(20, 30 - p.statuses.length)
  const virt = useMemo(() => status.map(([, x], n) => ({ id: -1 - n, name: x.v.slice(0, 60), category: from?.cats[x.v] ?? doneish(x.v) })), [status]), stats = [...p.statuses, ...virt]
  const set = { map, order, skipSame, status: Object.fromEntries(status.map(([k, x]) => [k, st[k] ?? guessStatus(x.v, p, from?.cats[x.v])])), person: Object.fromEntries(persons.map(([k, x]) => [k, k in who ? who[k] : guessPerson(x.v, people)])) }
  const out = useMemo(() => step === 2 ? build(head, body, p, set, have, PRIORITIES, me().today) : null, [step, map, order, st, who, skipSame, body, have, people])
  const need = !p.can_manage && !!out?.notes.some(n => n.k === 'need')
  // Hantar hanya status baru yang benar-benar digunakan, dengan nombor yang padat.
  const pack = () => { const used = virt.filter(v => out!.rows.some(r => r.status_id === v.id)), at = new Map(used.map((v, n) => [v.id, -1 - n])); return { statuses: used.map(({ name, category }) => ({ name, category })), rows: out!.rows.map(({ line, ...r }) => ({ ...r, status_id: at.get(r.status_id!) ?? r.status_id, ...(from?.said[line] && { said: from.said[line] }) })) } }
  const news = virt.filter(v => Object.values(set.status).includes(v.id)).length, lost = from ? head.filter((h, c) => h && !map[c] && col(c).some(v => v !== null)) : [], talks = from && out ? out.rows.reduce((n, r) => n + (from.said[r.line]?.length ?? 0), 0) : 0
  const send = async () => {
    if (!out) return; setBusy(true)
    try { setDone(await api('POST', `/projects/${p.id}/import`, { fields: out.fields, options: out.options, ...pack(), from: from?.source })); await qc.invalidateQueries() } catch (e: any) { toast(TS(e.message), true) } setBusy(false)
  }
  if (done) return <Sheet title={T('Import siap')} onClose={onClose} small foot={<><button className="btn ghost" onClick={async () => { if (await undoImport(p, done)) onClose() }}><Undo2 size={17} />{T('Batalkan import')}</button><button className="btn" autoFocus onClick={onClose}>{T('Lihat kerja')}</button></>}><div className="im-done" ref={top} tabIndex={-1}><Flow on /><h3>{T('{0} kerja masuk ke {1}', done.n, p.name)}</h3><p>{T('Tersilap? Import ini boleh dibatalkan dalam masa 24 jam.')}</p></div></Sheet>
  const steps = [T('Sumber'), T('Padankan'), T('Semak')], title = map.includes('title')
  return <Sheet wide title={T('Import ke {0}', p.name)} onClose={async () => { if (!step || await ask(T('Tutup import?'), T('Tutup'), T('Padanan yang dibuat akan hilang.'))) onClose() }}><div className="im" ref={top} tabIndex={-1}>
    <ol className="im-steps">{steps.map((s, n) => <li key={s} aria-current={n === step ? 'step' : undefined} className={n < step ? 'ok' : ''}><i>{n < step ? <Check size={15} /> : n + 1}</i><span>{s}</span></li>)}</ol>
    {step === 0 && <SourcePick v={src} set={setSrc} />}
    {step === 0 && src !== 'file' ? <Connect key={src} s={src} pid={p.id} done={pulled} /> : step === 0 ? <Pick p={p} busy={busy} pick={pick} text={s => open({ name: T('Teks yang ditampal'), sheets: [{ name: '', rows: paste(s) }] })} /> : step === 1 ? <>
      <div className="im-file">{from ? <SrcMark s={from.source} size={40} /> : <Badge name={/\.\w+$/.test(book!.name) ? book!.name : 'x.teks'} />}<div><b>{book!.name}</b><small>{T('{0} baris', body.length)}{rows.length >= MAX_ROWS && `, ${T('had {0} baris', MAX_ROWS)}`}</small></div>
        {book!.sheets.length > 1 && <label><span>{T('Helaian')}</span><select value={sheet} onChange={e => load(book!, +e.target.value)}>{book!.sheets.map((s, n) => <option key={n} value={n} disabled={!s.rows.length}>{s.name}</option>)}</select></label>}
        {!from && <label><span>{T('Baris tajuk lajur')}</span><select value={at} onChange={e => load(book!, sheet, +e.target.value)}><option value={-1}>{T('Tiada, semua baris ialah kerja')}</option>{rows.slice(0, 15).map((r, n) => <option key={n} value={n}>{n + 1}: {r.filter(x => x !== null).join(', ').slice(0, 60)}</option>)}</select></label>}</div>
      <p className="im-say">{title ? T('{0} daripada {1} lajur sudah dipadankan. Betulkan mana yang silap.', map.filter(Boolean).length, map.length) : <span className="err">{T('Pilih lajur mana yang jadi tajuk kerja.')}</span>}</p>
      <ul className="im-cols">{head.map((h, c) => { const v = col(c).filter(x => x !== null && String(x).trim()), t = map[c], isDate = ['start', 'due', 'created', 'done'].includes(t) || p.fields.some((f: any) => 'f' + f.id === t && f.kind === 'date'), show = (x: Cell) => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) ? `${short(x)} ${x.slice(0, 4)}` : typeof x === 'boolean' ? x ? T('Ya') : T('Tidak') : String(x)
        if (!v.length && !t) return null
        return <li key={c} className={t ? '' : 'off'}><div><b>{h || T('Lajur {0}', c + 1)}</b><small>{[...new Set(v.slice(0, 40).map(show))].slice(0, 3).join(', ') || T('Kosong')}</small></div><ArrowRight size={18} /><div>
          <select aria-label={T('Padankan {0}', h || T('Lajur {0}', c + 1))} value={t} onChange={e => { const x = e.target.value as Target; setMap(map.map((m, k) => k === c ? x : m === x && !MANY.includes(x) ? '' : m)) }}><option value="">{T('Jangan import')}</option><optgroup label={T('Maklumat kerja')}>{NAMES.filter(([k]) => (k !== 'sprint' && k !== 'release') || p.modules.includes(k)).map(([k, l]) => <option key={k} value={k}>{T(l)}</option>)}</optgroup>{(p.fields.length > 0 || p.can_manage) && <optgroup label={T('Field project')}>{p.fields.map((f: any) => <option key={f.id} value={'f' + f.id}>{f.name}</option>)}{p.can_manage && <option value="new">{T('Buat field baru: {0}', h || T('Lajur {0}', c + 1))}</option>}</optgroup>}</select>
          {isDate && dateOrder(v).unsure && <div className="im-order"><div className="seg-btn" role="group" aria-label={T('Susunan tarikh')}>{(['dmy', 'mdy'] as const).map(o => <button type="button" key={o} aria-pressed={order[c] === o} onClick={() => setOrder({ ...order, [c]: o })}>{o === 'dmy' ? T('Hari/bulan') : T('Bulan/hari')}</button>)}</div><small>{(() => { const x = String(v.find(x => typeof x === 'string' && /^\s*\d{1,2}[-/.]\d/.test(x))), y = date(x, order[c]); return `${x} = ${y ? `${short(y)} ${y.slice(0, 4)}` : '?'}` })()}</small></div>}</div></li> })}</ul>
      <SheetFoot back={<button type="button" className="btn ghost back" onClick={() => setStep(0)}>{T('Kembali')}</button>}><button className="btn" disabled={!title} onClick={() => setStep(2)}>{T('Semak kerja')}</button></SheetFoot></> : out && <>
      <div className="im-sum"><strong>{out.rows.length}</strong><span>{T('kerja akan masuk ke {0}', p.name)}{from && <small><SrcMark s={from.source} size={22} />{T('{0} dari {1}', from.name, SRC[from.source][0])}{talks > 0 && `, ${T('{0} komen', talks)}`}</small>}</span></div>
      {from?.cut && <p className="notice">{T('Hanya {0} kerja pertama diambil. Untuk selebihnya, bahagikan project itu atau guna fail.', MAX_IMPORT)}</p>}
      {lost.length > 0 && <p className="im-lost">{T('Tidak diimport: {0}.', lost.slice(0, 6).join(', '))} <button type="button" className="link" onClick={() => setStep(1)}>{T('Padankan lajur')}</button></p>}
      {out.same > 0 && <label className="im-same"><input type="checkbox" checked={skipSame} onChange={e => setSkip(e.target.checked)} /><span>{T('{0} kerja dengan tajuk yang sama sudah ada. Langkau.', out.same)}</span></label>}
      {out.notes.length > 0 && <ul className="im-notes">{out.notes.map(n => <li key={n.k + n.a}><AlertTriangle size={17} /><span>{say(n.k, n.n, n.a)}</span></li>)}</ul>}
      {need && <p className="err">{T('Kembali dan padankan field wajib, atau lengkapkan dalam fail anda.')}</p>}
      {(status.length > 0 || persons.length > 0) && <div className="im-maps">
        {status.length > 0 && <section><header><h3>{T('Status')}</h3>{canNew && lone.length > 0 && lone.length <= room && <button type="button" className="link" onClick={() => setSt(news ? {} : Object.fromEntries(lone.map(([k]) => [k, -1 - status.findIndex(s => s[0] === k)])))}>{news ? T('Guna status sedia ada') : T('Buat semua status asal')}</button>}</header>{locked(p) ? <p className="muted">{T('Project ini ada aliran kelulusan, jadi semua kerja bermula di {0}.', p.statuses[0].name)}</p> : <ul>{status.slice(0, 60).map(([k, x]) => { const id = set.status[k], c = stats.find((s: any) => s.id === id)?.category, own = virt[status.findIndex(s => s[0] === k)]; return <li key={k}><span><i className={`dot st-${c}`} />{x.v} <small>{x.n}</small></span><select aria-label={T('Status {0}', x.v)} value={id} onChange={e => setSt({ ...st, [k]: +e.target.value })}>{p.statuses.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}{own && canNew && lone.some(l => l[0] === k) && (id < 0 || news < room) && <option value={own.id}>{T('Buat status baru: {0}', own.name)}</option>}</select></li> })}</ul>}</section>}
        {persons.length > 0 && <section><h3>{T('Orang')}</h3><ul>{persons.slice(0, 200).map(([k, x]) => { const id = set.person[k], w = people.find((q: any) => q.id === id); return <li key={k}><span>{w ? <Face name={w.name} id={w.id} size={24} /> : <UserRound size={20} />}{x.v} <small>{x.n}</small></span><select aria-label={T('Penerima tugas {0}', x.v)} value={id ?? ''} onChange={e => setWho({ ...who, [k]: +e.target.value || null })}><option value="">{T('Belum ditugaskan')}</option>{people.map((q: any) => <option key={q.id} value={q.id}>{q.name}</option>)}</select></li> })}</ul></section>}</div>}
      {out.rows.length > 0 && <section className="im-prev"><h3>{T('Contoh selepas import')}</h3><ul className="list">{out.rows.slice(0, 20).map((r, n) => { const s = stats.find((x: any) => x.id === r.status_id), w = people.find((x: any) => x.id === r.assignee_id); return <li key={n} className="im-row"><Prio n={r.priority ?? 1} /><div><span>{r.title}</span><small>{[r.type ?? p.types[0], r.parent !== undefined && T('di bawah {0}', out.rows[r.parent].title), ...r.labels ?? []].filter(Boolean).join(', ')}</small></div><span className={`pill st-${s.category}`}>{s.name}</span>{r.due_date && <span className="date"><CalendarDays size={14} />{short(r.due_date)}</span>}<Face name={w?.name} id={w?.id} /></li> })}</ul>{out.rows.length > 20 && <p className="muted">{T('dan {0} lagi', out.rows.length - 20)}</p>}</section>}
      <SheetFoot back={<button type="button" className="btn ghost back" onClick={() => setStep(from ? 0 : 1)}>{T('Kembali')}</button>}><button className="btn" disabled={busy || !out.rows.length || need} onClick={send}>{busy ? T('Sedang import') : T('Import {0} kerja', out.rows.length)}</button></SheetFoot></>}
  </div></Sheet>
}
const say = (k: string, n: number, a = ''): string => ({
  date: () => T('{0} tarikh dalam "{1}" tak dapat dibaca, jadi dikosongkan', n, a), number: () => T('{0} nombor dalam "{1}" tak dapat dibaca, jadi dikosongkan', n, a), field: () => T('{0} nilai "{1}" tidak sah, jadi dikosongkan', n, a), need: () => T('{0} kerja tiada "{1}", iaitu field wajib', n, a),
  person: () => T('{0} kerja untuk "{1}" akan masuk tanpa penerima', n, a), priority: () => T('{0} kerja: keutamaan "{1}" tidak dikenali, jadi Biasa', n, a), type: () => T('{0} kerja: jenis "{1}" tiada dalam project ini', n, a), release: () => T('{0} kerja: versi "{1}" tiada atau sudah keluar', n, a), sprint: () => T('{0} kerja: sprint "{1}" tiada atau sudah tutup', n, a),
  blank: () => T('{0} baris tanpa tajuk dilangkau', n), swap: () => T('{0} kerja: tarikh mula selepas tarikh siap, jadi tarikh mula dikosongkan', n), long: () => T('{0} tajuk terlalu panjang dan dipotong', n), max: () => T('{0} baris tidak masuk. Had {1} kerja sekali import.', n, MAX_IMPORT), parent: () => T('{0} kerja: induk tiada dalam fail ini', n), deep: () => T('{0} subtask berada lebih satu aras, jadi masuk sebagai kerja biasa', n),
} as Record<string, () => string>)[k]?.() ?? k

export async function undoImport(p: any, m: { id: number; n: number; touched?: number }) {
  if (!await ask(T('Batalkan import?'), T('Batalkan import'), T('{0} kerja daripada import ini akan dipadam.', m.n) + (m.touched ? ' ' + T('{0} daripadanya sudah diubah selepas import, dan perubahan itu turut hilang.', m.touched) : ''))) return false
  return !!await act('DELETE', `/projects/${p.id}/import/${m.id}`, undefined, T('Import dibatalkan'))
}
// Baris jadual yang menenun masuk menjadi kad: gambaran import.
const Flow = ({ on }: { on?: boolean }) => <svg className={'im-flow' + (on ? ' on' : '')} viewBox="0 0 260 108" aria-hidden>
  <rect x="2" y="8" width="96" height="92" rx="10" fill="#fff" stroke="#9FD9CE" strokeWidth="2" /><path d="M2 30h96M2 53h96M2 76h96M34 8v92M66 8v92" stroke="#CBE9E2" strokeWidth="2" /><path d="M12 8h76a10 10 0 0 1 10 10v12H2V18A10 10 0 0 1 12 8z" fill="#176B41" />
  <path d="M108 54h34m-10-10 10 10-10 10" fill="none" stroke="var(--pandan)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className="im-arrow" />
  {['#FFC21A', '#5347D9', '#12A883'].map((c, n) => <g key={c} className="im-card" style={{ animationDelay: `${n * 130}ms` }}><rect x="156" y={8 + n * 32} width="100" height="28" rx="8" fill="#fff" stroke="#D5DFEA" strokeWidth="1.5" /><rect x="164" y={17 + n * 32} width="10" height="10" rx="3" fill={c} /><rect x="182" y={16 + n * 32} width={[42, 32, 46][n]} height="5" rx="2.5" fill="#54637A" /><rect x="182" y={26 + n * 32} width="28" height="4" rx="2" fill="#C6D2E0" /><circle cx="243" cy={22 + n * 32} r="7" fill={c} /></g>)}
</svg>
function Pick({ p, busy, pick, text }: { p: any; busy: boolean; pick: (f?: File) => void; text: (s: string) => void }) {
  const [over, setOver] = useState(false), [s, setS] = useState(''), box = useRef<HTMLInputElement>(null), ref = useRef(pick); ref.current = pick
  useEffect(() => {
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files'); let out = 0
    const move = (e: DragEvent) => { if (has(e)) { e.preventDefault(); clearTimeout(out); out = window.setTimeout(() => setOver(false), 200); setOver(true) } }, drop = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(false); ref.current(e.dataTransfer!.files[0]) } }
    document.addEventListener('dragover', move); document.addEventListener('drop', drop); return () => { clearTimeout(out); document.removeEventListener('dragover', move); document.removeEventListener('drop', drop) }
  }, [])
  const n = s.split('\n').filter(x => x.trim()).length
  return <div className="im-pick"><button type="button" className={'im-drop' + (over ? ' over' : '')} disabled={busy} onClick={() => box.current!.click()}><Flow on={over} /><span><b>{busy ? T('Sedang baca fail') : over ? T('Lepaskan fail di sini') : T('Pilih atau seret fail ke sini')}</b><small>{T('Excel (.xlsx) atau CSV, termasuk fail export dari Google Sheets, Jira dan sistem lain.')}</small></span></button>
    <input ref={box} type="file" hidden accept=".xlsx,.xlsm,.csv,.tsv,.txt" onChange={e => { pick(e.target.files![0]); e.target.value = '' }} />
    <div className="or">{T('atau')}</div>
    <form className="im-paste" onSubmit={e => { e.preventDefault(); if (n) text(s) }}><label htmlFor="im-t"><ClipboardPaste size={18} />{T('Salin sel dari Excel, tampal di sini')}</label><textarea id="im-t" rows={4} wrap="off" value={s} onChange={e => setS(e.target.value)} placeholder={T('Tajuk') + '\t' + T('Penerima tugas') + '\t' + T('Tarikh siap')} />
      <div><button type="button" className="btn plain" onClick={() => template(p)}><FileDown size={18} />{T('Muat turun fail contoh')}</button><button className="btn" disabled={!n}>{T('Guna teks ini')}</button></div></form></div>
}
export const ImportHint = ({ on }: { on: () => void }) => <button className="im-hint" onClick={on}><FileSpreadsheet size={24} /><span><b>{T('Dah ada kerja di tempat lain?')}</b>{T('Import dari Excel, Jira, Trello atau Asana.')}</span><ArrowRight size={18} /></button>
