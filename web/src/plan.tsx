// Pelan dan bayaran syarikat, serta resit.
import { useState } from 'react'
import { ArrowUpRight, Check, CircleCheck, Lock, Plus, Clock3, CreditCard, FileText, Landmark, Link2, Printer, TriangleAlert, Users, HardDrive } from 'lucide-react'
import { Link, useLocation, useSearch } from 'wouter'
import { DAY, modStart, nextTerm, price, rm, type Cycle, type Mod, type Plan } from '../../shared/bill.ts'
import { lang, T, TS } from './i18n.ts'
import { act, api, me, qc, useGet } from './lib.ts'
import { SheetFoot } from './controls.tsx'
import { CopyLine } from './repo.tsx'
import { MOD } from './lock.tsx'
import { Empty, Face, Loading, Problem, Row, Sheet } from './ui.tsx'

export const WAY: Record<string, string> = { billplz: 'Billplz', bayarcash: 'Bayarcash', senangpay: 'senangPay', securepay: 'SecurePay', bank: T('Pindahan bank'), link: T('Link bayaran') }
export const WayIcon = ({ k }: { k: string }) => k === 'bank' ? <Landmark /> : k === 'link' ? <Link2 /> : <CreditCard />
export const day = (d: any) => new Date(d).toLocaleDateString(lang === 'en' ? 'en-MY' : 'ms-MY', { day: 'numeric', month: 'long', year: 'numeric' })
export const size = (b: number) => b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.ceil(b / 1048576)} MB`
const ST: Record<string, [string, string]> = { paid: ['ok', T('Dibayar')], review: ['wait', T('Sedang disahkan')], rejected: ['bad', T('Tidak disahkan')], open: ['off', T('Belum dibayar')], expired: ['off', T('Luput')] }
export const BillState = ({ s }: { s: string }) => <span className={`pl-s ${ST[s][0]}`}>{ST[s][1]}</span>
// Setiap petak ialah satu tempat duduk, supaya beza antara pelan boleh dilihat tanpa membaca.
const Seats = ({ n }: { n: number }) => <span className="pl-seats" aria-hidden>{Array.from({ length: Math.min(n, 100) }, (_, i) => <i key={i} />)}</span>

export function PlanPage() {
  const { data: d, error } = useGet('/billing'), [cycle, setCycle] = useState<Cycle>('month'), [pick, setPick] = useState<Plan | Mod[] | null>(null), [cart, setCart] = useState<Mod[]>([]), [seenQ, setSeenQ] = useState(''), [ref, setRef] = useState<string | null>(null), search = useSearch(), [path, go] = useLocation()
  if (error) return <Problem e={error} />; if (!d) return <Loading />; if (!d.on) return <Empty title={T('Syarikat ini boleh guna semua tanpa had.')} />
  const bil = ref ?? new URLSearchParams(search).get('bil'), done = () => { setRef(null); if (search) go(path, { replace: true }) }
  // Datang dari halaman berkunci: terus ke bayaran untuk pilihan itu.
  if (search !== seenQ) { setSeenQ(search); const q = new URLSearchParams(search), m = d.mods.find((x: any) => x.key === q.get('modul')), p = d.plans.find((x: any) => String(x.id) === q.get('naik') && !x.free && x.people >= d.used); if (p) setPick(p); else if (m && !d.locked && startOf(d, m.key) !== null) setPick([m.key]) }
  const shutPick = () => { setPick(null); if (/modul=|naik=/.test(search)) go(path, { replace: true }) }
  const total = cart.reduce((n, k) => n + price(d.mods.find((m: any) => m.key === k), cycle), 0), base = d.plan.free ? 0 : price(d.plan, cycle), better = cart.length > 0 && d.plans.find((p: Plan) => !p.free && p.id !== d.plan.id && p.people >= d.used && [...cart, ...d.plan.mods].every(m => p.mods.includes(m as Mod)) && price(p, cycle) <= base + total)
  const people = d.people <= 40, save = Math.max(...d.plans.map((p: Plan) => p.month ? Math.round((p.month * 12 - p.year) / p.month) : 0), 0), pct = Math.min(100, d.bytes / (d.gb * 1073741824) * 100), ended = d.state === 'ended'
  return <div className="pl">
    <section className={`pl-now ${d.state}`}><div className="pl-who"><small>{T('Pelan sekarang')}</small><h2>{TS(d.plan.name)}</h2>
      <p>{d.state === 'free' ? T('Percuma selagi anda mahu.') : d.state === 'ok' ? T('Aktif hingga {0}', day(d.until)) : d.state === 'grace' ? T('Tamat pada {0}. Sambung dalam {1} hari.', day(d.until), d.days) : d.locked ? T('Pelan lama tamat pada {0}. Buat masa ini semua orang hanya boleh membaca.', day(d.until)) : T('Pelan lama tamat pada {0}.', day(d.until))}</p>
      {ended && d.locked && <p>{T('Sambung pelan, atau kurangkan ahli kepada {0} orang.', d.people)} <Link className="link" href="/ahli">{T('Buka senarai ahli')}</Link></p>}</div>
      <div className="pl-use"><h3><Users size={18} />{T('{0} daripada {1} orang', d.used, d.people)}</h3>
        {people ? <ul className="pl-face" aria-hidden>{d.team.slice(0, 40).map((m: any) => <li key={m.id}><Face name={m.name} id={m.id} size={32} /></li>)}{Array.from({ length: Math.max(0, d.people - d.team.length) }, (_, i) => <li key={'k' + i} className="no" />)}</ul> : <span className={`pl-bar${d.used >= d.people ? ' full' : ''}`}><i style={{ width: `${Math.min(100, d.used / d.people * 100)}%` }} /></span>}
        {!ended && d.used > d.people && <p className="notice">{T('{0} orang melebihi had. Semua boleh terus bekerja, tetapi orang baru tidak boleh ditambah.', d.used - d.people)}</p>}
        <h3><HardDrive size={18} />{T('{0} daripada {1} GB fail', size(d.bytes), d.gb)}</h3><span className={`pl-bar${pct >= 90 ? ' full' : ''}`}><i style={{ width: `${pct}%` }} /></span></div></section>
    <div className="pl-top"><div><h2>{T('Pilih pelan')}</h2><p className="muted">{T('Fungsi asas ada dalam setiap pelan. Harga tetap, walaupun ahli bertambah.')}</p></div>
      <div className="pl-cy" role="group" aria-label={T('Tempoh bayaran')}>{([['month', T('Bulanan')], ['year', T('Tahunan')]] as const).map(([k, l]) => <button key={k} aria-pressed={cycle === k} onClick={() => setCycle(k)}>{l}{k === 'year' && save > 0 && <small>{T('Jimat {0} bulan', save)}</small>}</button>)}</div></div>
    <ul className="pl-list">{d.plans.map((p: Plan) => { const now = p.id === d.plan.id, small = d.used > p.people, cost = price(p, cycle); return <li key={p.id} className={now ? 'now' : ''}>
      <header><h3>{TS(p.name)}</h3>{now && <span className="pl-s ok">{T('Pelan anda')}</span>}</header>
      <p className="pl-rm"><b>{p.free ? 'RM0' : rm(cost)}</b>{!p.free && <span>{cycle === 'year' ? T('setahun') : T('sebulan')}</span>}</p>
      <Seats n={p.people} /><ul className="pl-has"><li><Users size={17} />{T('Sehingga {0} orang', p.people)}</li><li><HardDrive size={17} />{T('{0} GB untuk fail', p.gb)}</li></ul>
      <ul className="pl-mods">{d.mods.map((m: any) => { const has = p.mods.includes(m.key); return <li key={m.key} className={has ? '' : 'no'}>{has ? <Check size={17} /> : <Lock size={15} />}<span>{MOD[m.key as Mod].name}{!has && <b className="sr"> {T('Berkunci')}</b>}</span></li> })}</ul>
      {p.free ? !now && <p className="muted">{T('Digunakan sendiri bila pelan berbayar tamat.')}</p> : small ? <p className="muted">{T('Syarikat anda ada {0} orang.', d.used)}</p> : <button className={now || d.state === 'free' && p === d.plans.find((x: Plan) => !x.free) ? 'btn' : 'btn ghost'} onClick={() => setPick(p)}>{now ? T('Teruskan {0}', TS(p.name)) : T('Pilih {0}', TS(p.name))}</button>}</li> })}</ul>
    <section className="pl-add"><h2>{T('Tambah modul sahaja')}</h2><p className="muted">{T('Kekal pada pelan sekarang dan langgan modul yang perlu.')}</p>
      <ul>{d.mods.map((m: any) => { const x = MOD[m.key as Mod], at = startOf(d, m.key), live = m.until && Date.now() < m.until + 7 * DAY, on = cart.includes(m.key); return <li key={m.key} className={on ? 'on' : ''}><span className="pl-ic"><x.I /></span><span className="grow"><b>{x.name}</b><small>{live ? Date.now() < m.until ? T('Aktif hingga {0}', day(m.until)) : T('Tamat pada {0}', day(m.until)) : at === null ? T('Ada dalam pelan anda') : at > Date.now() ? T('Percuma hingga {0}', day(at)) : x.say}</small></span>
        {at === null ? <span className="pl-s ok"><Check size={15} />{T('Termasuk')}</span> : <><span className="pl-p">{rm(price(m, cycle))} <small>{cycle === 'year' ? T('setahun') : T('sebulan')}</small></span><button className={on ? 'btn' : 'btn ghost'} disabled={d.locked} aria-pressed={on} aria-label={`${live ? T('Sambung') : T('Tambah')} ${x.name}`} onClick={() => setCart(on ? cart.filter(k => k !== m.key) : [...cart, m.key])}>{on ? <Check size={17} /> : !live && <Plus size={17} />}{on ? T('Dipilih') : live ? T('Sambung') : T('Tambah')}</button></>}</li> })}</ul>
      {d.locked && <p className="notice">{T('Sambung pelan dahulu sebelum menambah modul')}</p>}
      {cart.length > 0 && <div className="pl-cart" role="status"><span><b>{T('{0} modul', cart.length)}, {rm(total)}</b><small>{better ? T('Pelan {0} merangkumi semua ini dengan harga {1}.', TS(better.name), rm(price(better, cycle))) : cycle === 'year' ? T('setahun') : T('sebulan')}</small></span>{better && <button className="btn ghost" onClick={() => setPick(better)}>{T('Pilih {0}', TS(better.name))}</button>}<button className="btn" onClick={() => setPick(cart)}>{T('Teruskan')}</button></div>}</section>
    {d.bills.length > 0 && <section className="pl-his"><h2>{T('Bil dan resit')}</h2><ul>{d.bills.map((b: any) => <li key={b.id}><button onClick={() => b.state === 'paid' ? go('/resit/' + b.ref) : setRef(b.ref)}><span className="pl-ic"><WayIcon k={b.gateway} /></span><span><b>{TS(b.title)}</b><small>{day(b.paid_at ?? b.created_at)}, {WAY[b.gateway]}</small></span><strong>{rm(b.amount)}</strong><BillState s={b.state} /></button></li>)}</ul></section>}
    {pick && <Pay d={d} what={pick} start={cycle} onClose={shutPick} opened={r => { shutPick(); setCart([]); setRef(r) }} />}
    {bil && !pick && <BillSheet ref_={bil} onClose={done} />}</div>
}

const startOf = (d: any, m: string) => modStart({ mods: d.plan.mods, state: d.state, until: d.until, rate: d.sub.rate }, m, Date.now())
function Pay({ d, what, start, onClose, opened }: { d: any; what: Plan | Mod[]; start: Cycle; onClose: () => void; opened: (ref: string) => void }) {
  const [cycle, setCycle] = useState<Cycle>(start), [way, setWay] = useState(d.ways[0]?.kind ?? ''), [phone, setPhone] = useState(d.phone ?? ''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const now = Date.now(), p = Array.isArray(what) ? null : what, mods: any[] = p ? [] : d.mods.filter((m: any) => (what as Mod[]).includes(m.key)), cost = (c: Cycle) => p ? price(p, c) : mods.reduce((a, m) => a + price(m, c), 0), amount = cost(cycle)
  const credit = p ? d.mods.filter((m: any) => m.until > now && p.mods.includes(m.key)).reduce((a: number, m: any) => a + (m.until - now) / DAY * m.rate, 0) : 0, n = nextTerm(d.sub, p?.id ?? 0, amount, cycle, now, credit), ends = mods.map(m => nextTerm({ plan_id: m.until ? 1 : null, until: m.until, rate: m.rate ?? 0 }, 1, price(m, cycle), cycle, now, 0, startOf(d, m.key) ?? now).until)
  const free = !['bank', 'link'].includes(way)
  const pay = async (e: any) => {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      const r = await api('POST', '/billing/pay', { ...(p ? { plan_id: p.id } : { mods: what }), cycle, way, ...(way === 'securepay' ? { phone } : {}) })
      if (!free) { qc.invalidateQueries({ queryKey: ['/billing'] }); return opened(r.bill.ref) }
      if (r.url) { location.href = r.url; return }
      const f = document.createElement('form'); f.method = 'post'; f.action = r.form.action
      for (const [k, v] of Object.entries<string>(r.form.fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i) } document.body.append(f); f.submit()
    } catch (x: any) { setErr(TS(x.message)); setBusy(false) }
  }
  return <Sheet title={p ? T('Bayar pelan {0}', TS(p.name)) : mods.length > 1 ? T('Bayar {0} modul', mods.length) : T('Bayar modul {0}', MOD[mods[0].key as Mod].name)} onClose={onClose}>{!d.ways.length ? <div className="stack"><p>{T('Belum ada cara bayar disediakan. Hubungi pemilik Selaras.')}</p></div> : <form className="stack" onSubmit={pay}>
    <fieldset className="choices pl-two"><legend className="sr">{T('Tempoh bayaran')}</legend>{([['month', T('Sebulan')], ['year', T('Setahun')]] as const).map(([k, l]) => <label key={k}><input type="radio" name="tempoh" checked={cycle === k} onChange={() => setCycle(k)} /><span><b>{l}</b><small className="muted">{rm(cost(k))}</small></span></label>)}</fieldset>
    <fieldset className="choices pl-ways"><legend>{T('Cara bayar')}</legend>{d.ways.map((w: any) => <label key={w.kind}><input type="radio" name="cara" checked={way === w.kind} onChange={() => setWay(w.kind)} /><span className="pl-ic"><WayIcon k={w.kind} /></span><span><b>{w.label ?? WAY[w.kind]}{w.sandbox && <em>{T('Mod ujian')}</em>}</b><small className="muted">{w.kind === 'bank' ? T('Disahkan oleh kami selepas wang diterima') : w.kind === 'link' ? T('Buka halaman bayaran lain') : T('Aktif sebaik sahaja dibayar')}</small></span></label>)}</fieldset>
    {way === 'securepay' && <Row label={T('Nombor telefon')} hint={T('Diperlukan oleh SecurePay.')}><input type="tel" required autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} /></Row>}
    <dl className="pl-sum">{p ? <><div><dt>{T('Aktif hingga')}</dt><dd>{day(n.until)}</dd></div>{n.extra > 0 && <div><dt>{T('Baki langganan lama')}</dt><dd>{T('Tambah {0} hari', n.extra)}</dd></div>}</> : mods.map((m, k) => <div key={m.key}><dt>{MOD[m.key as Mod].name}<small>{T('hingga {0}', day(ends[k]))}</small></dt><dd>{rm(price(m, cycle))}</dd></div>)}<div className="all"><dt>{T('Jumlah')}</dt><dd>{rm(amount)}</dd></div></dl>
    <p className="muted">{T('Bayaran sekali sahaja. Kami ingatkan sebelum tamat, dan tiada potongan automatik.')}</p>{err && <p className="err" role="alert">{err}</p>}
    <SheetFoot><button className="btn" disabled={busy || !way}>{busy ? T('Membuka bayaran') : free ? T('Bayar {0}', rm(amount)) : T('Teruskan')}</button></SheetFoot></form>}</Sheet>
}

function BillSheet({ ref_, onClose }: { ref_: string; onClose: () => void }) {
  const [t0] = useState(Date.now), [over, setOver] = useState(false), { data: b, error } = useGet('/billing/bills/' + ref_, over ? undefined : 4000), [note, setNote] = useState(''), hand = b && ['bank', 'link'].includes(b.gateway), stop = b && (b.state !== 'open' || hand)
  if (!over && (stop || Date.now() - t0 > 180_000)) { setOver(true); if (b?.state === 'paid') qc.invalidateQueries({ predicate: q => q.queryKey[0] === '/billing' || q.queryKey[0] === '/me' }) }
  const Big = ({ s, title, children }: any) => <div className={`pl-big ${s}`} role="status">{s === 'ok' ? <CircleCheck /> : s === 'bad' ? <TriangleAlert /> : <Clock3 />}<h3>{title}</h3>{children}</div>
  const failed = b?.failed_at && b.state === 'open' && !hand
  return <Sheet title={b ? TS(b.title) : T('Bil')} onClose={onClose}>{error ? <Problem e={error} /> : !b ? <Loading /> : b.state === 'paid' ? <div className="stack"><Big s="ok" title={T('Bayaran diterima')}><p>{b.mods && Object.keys(b.mods).length ? T('Modul aktif hingga {0}.', day(b.until_at)) : T('Pelan aktif hingga {0}.', day(b.until_at))}</p></Big><div className="sheet-foot"><button className="btn ghost" onClick={onClose}>{T('Selesai')}</button><Link className="btn" href={'/resit/' + b.ref}><FileText size={17} />{T('Lihat resit')}</Link></div></div>
    : b.state === 'review' ? <Big s="wait" title={T('Sedang disahkan')}><p>{T('Kami akan beritahu anda sebaik sahaja bayaran {0} disahkan. Rujukan {1}.', rm(b.amount), b.ref)}</p></Big>
    : b.state === 'rejected' ? <Big s="bad" title={T('Bayaran tidak dapat disahkan')}><p>{b.note || T('Hubungi kami kalau wang sudah ditolak daripada akaun anda.')}</p><small>{b.ref}</small></Big>
    : b.state === 'expired' ? <Big s="bad" title={T('Bil ini sudah luput')}><p>{T('Pilih pelan sekali lagi untuk membayar.')}</p></Big>
    : hand ? <form className="stack" onSubmit={async e => { e.preventDefault(); await act('POST', `/billing/bills/${b.ref}/sent`, { note }, T('Dihantar untuk disahkan')) }}>
      <p className="pl-amt"><small>{b.gateway === 'bank' ? T('Pindahkan tepat') : T('Jumlah')}</small><b>{rm(b.amount)}</b></p>
      {b.gateway === 'bank' ? b.bank && <><dl className="pl-sum"><div><dt>Bank</dt><dd>{b.bank.bank}</dd></div><div><dt>{T('Nama akaun')}</dt><dd>{b.bank.holder}</dd></div></dl><CopyLine label={T('Nombor akaun')} text={b.bank.account} /><CopyLine label={T('Rujukan pindahan')} text={b.ref} />{b.bank.note && <p className="muted">{b.bank.note}</p>}</>
        : b.link && <><a className="btn" href={b.link} target="_blank" rel="noreferrer">{T('Buka halaman bayaran')}<ArrowUpRight size={17} /></a><CopyLine label={T('Rujukan')} text={b.ref} /></>}
      <Row label={T('Nombor transaksi')} hint={T('Pilihan. Ada pada resit bank anda.')}><input maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></Row>
      <SheetFoot back={<button type="button" className="btn ghost" onClick={onClose}>{T('Bayar kemudian')}</button>}><button className="btn"><Check size={18} />{T('Saya sudah bayar')}</button></SheetFoot></form>
    : <div className="stack"><Big s={failed ? 'bad' : 'wait'} title={failed ? T('Bayaran tidak berjaya') : T('Menunggu pengesahan')}><p>{failed ? T('Tiada pelan diaktifkan. Anda boleh cuba sekali lagi.') : over ? T('Pengesahan mengambil masa lebih lama. Anda boleh tutup halaman ini, dan kami beritahu bila ia selesai.') : T('Biasanya beberapa saat sahaja.')}</p>{!failed && !over && <span className="loading"><i /><i /><i /></span>}<small>{b.ref}</small></Big><div className="sheet-foot"><button className="btn ghost" onClick={onClose}>{T('Tutup')}</button></div></div>}</Sheet>
}

export function Receipt({ id }: { id: string }) {
  const { data: b, error } = useGet('/billing/bills/' + id); if (error) return <Problem e={error} />; if (!b) return <Loading />; if (b.state !== 'paid') return <Empty title={T('Bil ini belum dibayar')} />
  return <div className="pl-doc"><header className="page-head"><h1>{T('Resit')}</h1><div className="acts"><Link className="btn ghost" href="/syarikat/pelan">{T('Kembali')}</Link><button className="btn" onClick={() => print()}><Printer size={18} />{T('Cetak atau simpan PDF')}</button></div></header>
    <article className="pl-r"><div className="pl-rh"><div><img src="/icon.svg" alt="" width="40" height="40" /><b>Selaras</b><p>{b.seller}</p></div><div><small>{T('Nombor resit')}</small><b>R{String(b.id).padStart(6, '0')}</b><small>{T('Tarikh')}</small><b>{day(b.paid_at)}</b></div></div>
      <div className="pl-rt"><small>{T('Dibayar oleh')}</small><b>{b.org_name}</b><p>{b.payer}</p></div>
      <table><thead><tr><th>{T('Perkara')}</th><th>{T('Jumlah')}</th></tr></thead><tbody>{Object.keys(b.mods ?? {}).length > 1 ? Object.entries<number>(b.mods).map(([m, cost]) => <tr key={m}><td>{T('Modul {0}', MOD[m as Mod].name)}<small>{b.cycle === 'year' ? T('Setahun') : T('Sebulan')}</small></td><td>{rm(cost)}</td></tr>) : <tr><td>{TS(b.title)}<small>{T('{0} hingga {1}', day(b.from_at), day(b.until_at))}</small></td><td>{rm(b.amount)}</td></tr>}</tbody><tfoot><tr><th>{T('Jumlah dibayar')}</th><td>{rm(b.amount)}</td></tr></tfoot></table>
      <p className="muted">{WAY[b.gateway]}, {T('rujukan {0}', b.ref)}{b.paid_ref && b.paid_ref !== b.ref && ` (${b.paid_ref})`}{b.sandbox && `. ${T('Mod ujian')}`}</p></article></div>
}
// Jalur di atas setiap halaman bila pelan perlu perhatian.
export function PlanStrip() {
  const [at] = useLocation(), p = me().plan, boss = me().role === 'admin'; if (!p || at === '/syarikat/pelan' || !(p.locked || p.state === 'grace' && boss)) return null
  return <div className="ph-strip off" role="status"><TriangleAlert /><span>{p.locked ? boss ? T('Pelan sudah tamat, jadi semua orang hanya boleh membaca.') : T('Pelan syarikat sudah tamat. Buat masa ini anda hanya boleh membaca.') : T('Pelan {0} sudah tamat. Sambung dalam {1} hari supaya kerja team tidak terganggu.', TS(p.name), p.days)}</span>{boss && <Link href="/syarikat/pelan">{T('Sambung pelan')}</Link>}</div>
}
