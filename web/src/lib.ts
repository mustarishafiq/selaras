import { useMemo } from 'react'
import { lang, T, TS } from './i18n.ts'
import { QueryClient, useQuery } from '@tanstack/react-query'
export const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: (n, e: any) => n < 2 && !(e.status >= 400 && e.status < 500) } } })
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response
  try { r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }) }
  catch { throw Object.assign(new Error(T('Tiada sambungan ke server. Semak internet anda.')), { status: 0 }) }
  const j = await r.json().catch(() => ({ error: T('Server tidak menjawab dengan betul') }))
  if (r.status === 403 && j.error === 'Akaun syarikat ini digantung') qc.invalidateQueries({ queryKey: ['/me'] })
  if (!r.ok) throw Object.assign(new Error(j.error ?? T('Ada masalah')), { status: r.status })
  return j
}
export const useGet = <T = any>(path: string | null, every?: number) => useQuery<T, any>({ queryKey: [path], queryFn: () => api('GET', path!), enabled: !!path, refetchInterval: every })
export let toast: (text: string, bad?: boolean, undo?: () => void) => void = () => {}
export const setToast = (f: typeof toast) => { toast = f }
export async function act(method: string, path: string, body?: unknown, ok?: string): Promise<any> {
  try { const r = await api(method, path, body); if (ok) toast(ok); return r }
  catch (e: any) { toast(TS(e.message), true); return null }
  finally { await qc.invalidateQueries() }
}
export async function patchItem(id: number, body: Record<string, unknown>) {
  const r = await act('PATCH', `/items/${id}`, body)
  if (r?.approval_requested) toast(T('Dihantar untuk kelulusan'))
  else if (r?.moved?.length) toast(T('{0} kerja selepasnya turut bergerak', r.moved.length))
  return r
}
const EN = lang === 'en'
const M = EN ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] : ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis']
export const DAYS = EN ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] : ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'], D = DAYS
export const MONTHS = EN ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] : ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember']
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
export const diff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5)
export const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
export const short = (d: string) => `${+d.slice(8)} ${M[+d.slice(5, 7) - 1]}`
export const due = (d: string, t: string) => { const n = diff(d, t); return n === 0 ? T('Hari ini') : n === 1 ? T('Esok') : n === -1 ? T('Semalam') : n < 0 ? T('Lewat {0} hari', -n) : n < 7 ? D[dow(d)] : short(d) }
export const ago = (s: string) => { const m = Math.floor((Date.now() - Date.parse(s)) / 6e4); return m < 1 ? T('baru tadi') : m < 60 ? T('{0} minit lalu', m) : m < 1440 ? T('{0} jam lalu', Math.floor(m / 60)) : T('{0} hari lalu', Math.floor(m / 1440)) }
export const me = () => qc.getQueryData<any>(['/me'])

// Orang dalam syarikat, tanpa tetamu.
const NONE: any[] = []
export const useStaff = () => { const { data } = useGet<any[]>(me()?.guest ? null : '/members'); return useMemo(() => data?.filter(x => !x.guest) ?? NONE, [data]) }
