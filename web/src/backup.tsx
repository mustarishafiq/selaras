// Tetapan > Backup: satu butang untuk muat turun semua data syarikat.
import { useState } from 'react'
import { Archive, Download, FileImage, FileSpreadsheet, FileText, Folder, FolderOpen, ShieldCheck } from 'lucide-react'
import { T, TS } from './i18n.ts'
import { act, ago, me, qc, toast, useGet } from './lib.ts'
import { Face, Loading, Problem } from './ui.tsx'

export const BackupIcon = ({ size = 24 }: { size?: number }) => <Archive size={size} className="ch-mail" aria-hidden />
const size = (n: number) => n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${(n / 1073741824).toFixed(1)} GB`
export function BackupPage() {
  const { data: d, error } = useGet('/org/backup'), [files, setFiles] = useState(true), [busy, setBusy] = useState(false); if (error) return <Problem e={error} />; if (!d) return <Loading />
  const go = async () => { setBusy(true); const r = await act('POST', '/org/backup', { files }); setBusy(false); if (!r) return; const a = document.createElement('a'); a.href = r.url; a.download = ''; a.click(); toast(T('Muat turun bermula. Lihat dalam senarai muat turun browser anda.')); qc.invalidateQueries({ queryKey: ['/org/backup'] }) }
  const some = d.files > 0, all = files || !some
  return <div className="bu"><section className="panel bu-main"><span className="sf-ic on big"><Archive /></span><h2>{T('Simpan salinan semua data anda')}</h2><p className="muted">{T('Satu fail ZIP yang boleh dibuka tanpa Selaras. Data ini milik anda, jadi ambil bila-bila masa.')}</p>
      <dl className="bu-n">{[[d.projects, T('{0} project', d.projects)], [d.items, T('{0} kerja', d.items)], [d.docs, T('{0} dokumen', d.docs)], [d.files, T('{0} lampiran', d.files)]].map(([n, t]) => [n, t.replace(/^\S+ /, '')]).map(([n, l]) => <div key={l}><dd>{n.toLocaleString()}</dd><dt>{l}</dt></div>)}</dl>
      {some && <fieldset className="choices bu-pick"><legend className="sr">{T('Apa yang disertakan')}</legend><label><input type="radio" name="bu" checked={files} onChange={() => setFiles(true)} /><span><b>{T('Semua, termasuk lampiran')}</b><small>{T('Kira-kira {0}', size(d.bytes + d.items * 900))}</small></span></label><label><input type="radio" name="bu" checked={!files} onChange={() => setFiles(false)} /><span><b>{T('Tanpa lampiran')}</b><small>{T('Lebih kecil dan cepat')}</small></span></label></fieldset>}
      <button className="btn big" disabled={busy} onClick={go}><Download size={19} />{T('Muat turun backup')}</button>
      <p className="muted bu-note">{T('Admin lain diberitahu setiap kali backup diambil. Simpan fail ini di tempat yang selamat.')}</p></section>
    <section className="panel bu-in"><h2>{T('Apa yang ada di dalam')}</h2><ul className="bu-tree"><li><FolderOpen /><b>Project</b><ul><li><FolderOpen /><b>{T('Setiap project')}</b><ul>
        <li><FileSpreadsheet /><span>{T('Kerja') + '.xlsx'}<small>{T('Kerja, komen, masa dan sejarah')}</small></span></li><li><FileText /><span>{T('Dokumen')}<small>{T('Buka dalam mana-mana browser')}</small></span></li><li className={all ? '' : 'off'}><FileImage /><span>{T('Lampiran')}<small>{all ? T('Ikut kod kerja') : T('Tidak disertakan')}</small></span></li></ul></li></ul></li>
      <li><FileSpreadsheet /><span>{T('Syarikat') + '.xlsx'}<small>{T('Ahli, cuti dan log audit')}</small></span></li><li><Folder /><span>data<small>{T('Semua data dalam JSON, untuk sistem lain')}</small></span></li></ul>
      <p className="bu-no"><ShieldCheck />{T('Password, kunci API dan token sambungan tidak disertakan.')}</p></section>
    {d.past.length > 0 && <section className="panel bu-past"><h2>{T('Backup sebelum ini')}</h2><ul>{d.past.map((x: any) => <li key={x.id}><Face name={x.name} id={x.user_id} size={32} /><span><b>{x.user_id === me().id ? T('Anda') : x.name}</b><small>{TS(x.text)}</small></span><time>{ago(x.created_at)}</time></li>)}</ul></section>}</div>
}
