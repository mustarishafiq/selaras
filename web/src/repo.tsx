import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Copy, ExternalLink, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, KeyRound, MoreHorizontal, Trash2, TriangleAlert } from 'lucide-react'
import { T, TS } from './i18n.ts'
import { act, ago, toast, useGet } from './lib.ts'
import { ask, Menu, SheetFoot } from './controls.tsx'
import { Loading, Problem, Sheet } from './ui.tsx'

type Host = 'github' | 'gitlab' | 'bitbucket'
const HOST: Record<Host, { name: string; color: string; d: string; pr: string }> = {
  github: { name: 'GitHub', color: '#24292F', pr: 'Pull request', d: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12' },
  gitlab: { name: 'GitLab', color: '#D9400B', pr: 'Merge request', d: 'm23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z' },
  bitbucket: { name: 'Bitbucket', color: '#0C54C4', pr: 'Pull request', d: 'M.778 1.213a.768.768 0 00-.768.892l3.263 19.81c.084.5.515.868 1.022.873H19.95a.772.772 0 00.77-.646l3.27-20.03a.768.768 0 00-.768-.891zM14.52 15.53H9.522L8.17 8.466h7.561z' },
}
const Logo = ({ k, size = 26 }: { k: Host; size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill={HOST[k].color} aria-hidden="true"><path d={HOST[k].d} /></svg>
const copy = async (s: string, ok: string) => { try { await navigator.clipboard.writeText(s); toast(ok); return true } catch { toast(T('Tak dapat disalin. Pilih teks dan salin sendiri.'), true); return false } }
export function CopyLine({ label, text }: { label: string; text: string }) {
  const [ok, setOk] = useState(false)
  return <div className="vc-copy"><span>{label}</span><code>{text}</code><button type="button" className="btn ghost" aria-label={T('Salin {0}', label)} onClick={async () => { if (await copy(text, T('{0} disalin', label))) { setOk(true); setTimeout(() => setOk(false), 1600) } }}>{ok ? <Check size={17} /> : <Copy size={17} />}<span>{T('Salin')}</span></button></div>
}
// Nama butang ditulis seperti yang tertera pada laman itu, jadi ia tidak diterjemah.
const STEPS: Record<Host, { go: string[]; url: string; key: string; on: string[]; more?: string; save: string }> = {
  github: { go: ['Settings', 'Webhooks', 'Add webhook'], url: 'Payload URL', key: 'Secret', more: 'Let me select individual events', on: ['Pushes', 'Pull requests'], save: 'Add webhook' },
  gitlab: { go: ['Settings', 'Webhooks', 'Add new webhook'], url: 'URL', key: 'Secret token', on: ['Push events', 'Merge request events'], save: 'Add webhook' },
  bitbucket: { go: ['Repository settings', 'Webhooks', 'Add webhook'], url: 'URL', key: 'Secret', on: ['Repository: Push', 'Pull request: Created', 'Pull request: Updated', 'Pull request: Merged', 'Pull request: Declined'], save: 'Save' },
}
function Setup({ p, id, secret, fresh, onClose }: { p: any; id: number; secret: string; fresh?: boolean; onClose: () => void }) {
  const { data } = useGet(`/projects/${p.id}/repos`, 3000), r = data?.repos.find((x: any) => x.id === id)
  if (!r) return <Sheet title={T('Sambung repo')} onClose={onClose}><Loading /></Sheet>
  const s = STEPS[r.kind as Host], h = HOST[r.kind as Host], local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(r.hook)
  return <Sheet title={<span className="vc-title"><Logo k={r.kind} />{T('Sambung {0}', h.name)}</span>} onClose={onClose}><div className="vc-setup">
    {local && <p className="vc-warn"><TriangleAlert size={18} />{T('Selaras ini berjalan pada komputer sendiri, jadi {0} belum boleh sampai kepadanya. Sambungkan selepas ada alamat web.', h.name)}</p>}
    <ol className="vc-steps">
      <li><h3>{T('Buka repo di {0}', h.name)}</h3><p className="vc-path">{s.go.map((x, n) => <span key={x}>{n > 0 && <ArrowRight size={14} />}<b>{x}</b></span>)}</p></li>
      <li><h3>{T('Tampal dua maklumat ini')}</h3><CopyLine label={s.url} text={r.hook} /><CopyLine label={s.key} text={secret} /><p className="muted">{T('Kod rahsia ini dipaparkan sekali sahaja. Kalau hilang, buat kod baru.')}</p></li>
      <li><h3>{T('Tanda apa yang perlu dihantar')}</h3>{s.more && <p>{T('Pilih')} <b>{s.more}</b>.</p>}<ul className="vc-on">{s.on.map(x => <li key={x}><Check size={15} />{x}</li>)}</ul></li>
      <li><h3>{T('Tekan {0}', s.save)}</h3><p className="muted">{r.kind === 'github' ? T('GitHub terus hantar mesej percubaan.') : r.kind === 'gitlab' ? T('Kemudian tekan Test pada webhook itu, atau push satu commit.') : T('Kemudian push satu commit untuk mencubanya.')}</p></li>
    </ol>
    <State r={r} big />
    <SheetFoot back={fresh && !r.seen_at ? <button type="button" className="btn ghost" onClick={async () => { onClose(); await act('DELETE', `/projects/${p.id}/repos/${id}`) }}>{T('Batal')}</button> : <></>}><button type="button" className="btn" onClick={onClose}>{r.seen_at && !r.error ? T('Selesai') : T('Dah tampal')}</button></SheetFoot></div></Sheet>
}
function State({ r, big }: { r: any; big?: boolean }) {
  const k = r.error ? 'bad' : r.seen_at ? 'ok' : 'wait'
  const at = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (big && k !== 'wait') at.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [big, k])
  return <p ref={at} className={`vc-state ${k}${big ? ' big' : ''}`} role={big ? 'status' : undefined}><i aria-hidden="true">{k === 'ok' ? <Check /> : k === 'bad' ? <TriangleAlert /> : null}</i><span>{k === 'bad' ? T('Mesej ditolak: {0}', TS(r.error)) : k === 'ok' ? T('Bersambung, mesej terakhir {0}', ago(r.seen_at)) : T('Menunggu mesej pertama')}</span></p>
}
export function Repos({ p, base }: { p: any; base: string }) {
  const { data: d, error } = useGet(`${base}/repos`), [now, setNow] = useState<{ id: number; secret: string; fresh?: boolean } | null>(null), [busy, setBusy] = useState(false)
  if (error) return <Problem e={error} />
  if (!d) return <Loading />
  const make = async (kind: Host) => { if (busy) return; setBusy(true); const r = await act('POST', `${base}/repos`, { kind }); setBusy(false); if (r) setNow({ ...r, fresh: true }) }
  const mr = d.repos.length > 0 && d.repos.every((r: any) => r.kind === 'gitlab') ? 'Merge request' : 'Pull request', code = `${p.key}-12`
  const move = (k: 'branch' | 'open' | 'merge', icon: ReactNode, text: string) => { const s = p.statuses.find((x: any) => x.id === d.moves[k]); return <li><span className="vc-ev"><i>{icon}</i>{text}</span><ArrowRight size={18} aria-hidden="true" /><label className={`vc-to${s ? ` st-${s.category}` : ''}`}><select aria-label={text} value={d.moves[k] ?? ''} onChange={e => act('PATCH', `${base}/repos`, { [k]: +e.target.value || null }, T('Disimpan'))}><option value="">{T('Tak bergerak')}</option>{p.statuses.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>{s?.needs_approval && <small>{T('Pelulus akan diminta meluluskannya dahulu.')}</small>}</li> }
  return <><section><h2>{T('Sambung repo code')}</h2><p className="muted">{T('Kerja bergerak sendiri bila code dibuka atau di-merge. Selaras tidak boleh membaca atau mengubah code dalam repo.')}</p>
      <div className="vc-pick">{(Object.keys(HOST) as Host[]).map(k => <button key={k} type="button" disabled={busy} onClick={() => make(k)}><Logo k={k} size={32} /><b>{HOST[k].name}</b><span>{T('Sambung')}</span></button>)}</div>
      {d.repos.length > 0 && <ul className="vc-list">{d.repos.map((r: any) => <li key={r.id}><Logo k={r.kind} /><div>{r.name ? <b>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a> : r.name}</b> : <b>{T('Repo {0} baru', HOST[r.kind as Host].name)}</b>}<State r={r} /></div>
        <Menu label={T('Pilihan {0}', r.name ?? HOST[r.kind as Host].name)} className="icon" trigger={<MoreHorizontal />} items={[
          { label: T('Buat kod rahsia baru'), icon: <KeyRound size={18} />, on: async () => { if (await ask(T('Buat kod rahsia baru?'), T('Buat kod baru'), T('Kod lama berhenti berfungsi. Kod baru perlu ditampal dalam {0}.', HOST[r.kind as Host].name))) { const x = await act('POST', `${base}/repos/${r.id}/secret`); if (x) setNow(x) } } },
          { label: T('Putuskan sambungan'), red: true, icon: <Trash2 size={18} />, on: async () => { if (await ask(T('Putuskan {0}?', r.name ?? HOST[r.kind as Host].name), T('Putuskan'), T('Pautan branch, commit dan pull request daripada repo ini hilang daripada semua kerja. Code dalam repo tidak terjejas.'))) act('DELETE', `${base}/repos/${r.id}`, undefined, T('Sambungan diputuskan')) } }]} /></li>)}</ul>}</section>
    {d.repos.length > 0 && <><section><h2>{T('Bila code bergerak')}</h2><p className="muted">{T('Kerja hanya bergerak ke depan. Peraturan aliran kerja dan kelulusan tetap dipatuhi.')}</p>
      <ul className="vc-moves">{move('branch', <GitBranch />, T('Branch dibuat'))}{move('open', <GitPullRequest />, T('{0} dibuka', mr))}{move('merge', <GitMerge />, T('{0} di-merge', mr))}</ul></section>
    <section><h2>{T('Cara menulisnya')}</h2><p className="muted">{T('Letak kod kerja supaya Selaras tahu kerja mana yang dimaksudkan.')}</p>
      <dl className="vc-eg"><div><dt><GitBranch size={17} />{T('Nama branch')}</dt><dd><code><mark>{code}</mark>-{T('betulkan-login')}</code></dd></div><div><dt><GitPullRequest size={17} />{T('Tajuk {0}', mr.toLowerCase())}</dt><dd><code><mark>{code}</mark> {T('Betulkan login')}</code></dd></div><div><dt><GitCommitHorizontal size={17} />{T('Mesej commit')}</dt><dd><code>{T('Betulkan login')} (<mark>{code}</mark>)</code></dd></div></dl>
      <p className="muted">{T('Commit dipaparkan pada kerja, tetapi tidak menggerakkannya.')}</p></section></>}
    {now && <Setup p={p} {...now} onClose={() => setNow(null)} />}</>
}
const PR: Record<string, [() => string, typeof GitMerge]> = { open: [() => T('Dibuka'), GitPullRequest], draft: [() => T('Draf'), GitPullRequestDraft], merged: [() => T('Di-merge'), GitMerge], closed: [() => T('Ditutup'), GitPullRequestClosed] }
export function PrChip({ state }: { state: string }) { const x = PR[state]; if (!x || state === 'closed') return null; const I = x[1]; return <span className={`label pr-${state}`} title={`Pull request: ${x[0]()}`}><I size={13} />PR</span> }
export function Dev({ i, p }: { i: any; p: any }) {
  const [all, setAll] = useState(false)
  if (!i.dev.length && (!p.repo_count || !p.can_write)) return null
  const by = (k: string) => i.dev.filter((x: any) => x.kind === k), prs = by('pr'), br = by('branch'), co = by('commit'), name = `${i.code}-${i.title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')}`.replace(/-$/, '')
  const Text = ({ x, children }: { x: any; children: ReactNode }) => x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{children}<ExternalLink size={14} aria-hidden="true" /></a> : <span className="vc-t">{children}</span>
  return <section className="dv"><h3>Code</h3>{i.dev.length > 0 && <ul>
    {prs.map((x: any) => { const [say, I] = PR[x.state] ?? PR.open; return <li key={x.id}><i className={`pr-${x.state}`}><I size={17} /></i><div><Text x={x}>{x.title}</Text><small>{x.host === 'gitlab' ? '!' : '#'}{x.ref} {T('dalam')} {x.repo}{x.author && `, ${x.author}`}</small></div><em className={`pill pr-${x.state}`}>{say()}</em></li> })}
    {br.map((x: any) => <li key={x.id}><i><GitBranch size={17} /></i><div><Text x={x}><code>{x.ref}</code></Text></div></li>)}
    {(all ? co : co.slice(0, 3)).map((x: any) => <li key={x.id}><i><GitCommitHorizontal size={17} /></i><div><Text x={x}>{x.title}</Text><small><code>{x.ref.slice(0, 7)}</code>{x.author && ` ${x.author}`}, {ago(x.at)}</small></div></li>)}</ul>}
    {co.length > 3 && !all && <button className="link" onClick={() => setAll(true)}>{T('Tunjuk {0} commit lagi', co.length - 3)}</button>}
    {p.can_write && p.repo_count > 0 && !br.length && !prs.length && <div className="dv-new"><GitBranch size={17} /><code>{name}</code><button className="btn ghost" onClick={() => copy(name, T('Nama branch disalin'))}><Copy size={16} />{T('Salin')}</button><small>{T('Guna nama branch ini supaya code terpaut dengan kerja.')}</small></div>}</section>
}
