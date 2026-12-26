// Baca mesej webhook GitHub, GitLab dan Bitbucket Cloud ke dalam satu bentuk yang sama.
import { createHmac, timingSafeEqual } from 'node:crypto'
export type Kind = 'github' | 'gitlab' | 'bitbucket'
export type PrState = 'open' | 'draft' | 'merged' | 'closed'
export type News = { repo: { name: string; url: string | null }; branches: { name: string; url: string | null; gone: boolean }[]; commits: { id: string; text: string; url: string | null; author: string | null; at: string | null }[]; pr: { no: string; title: string; branch: string; url: string | null; state: PrState; author: string | null } | null }
type Head = (name: string) => string | undefined

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
export const sign = (secret: string, raw: string | Buffer) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')
export const sender = (h: Head): Kind | null => h('x-github-event') ? 'github' : h('x-gitlab-event') ? 'gitlab' : h('x-event-key') ? 'bitbucket' : null
// GitHub dan Bitbucket menandatangani isi mesej. GitLab menghantar kod rahsia itu sendiri.
export const trusted = (kind: Kind, secret: string, h: Head, raw: Buffer) => same(h(kind === 'github' ? 'x-hub-signature-256' : kind === 'gitlab' ? 'x-gitlab-token' : 'x-hub-signature') ?? '', kind === 'gitlab' ? secret : sign(secret, raw))

const str = (x: unknown, n = 300) => typeof x === 'string' ? x.slice(0, n) : typeof x === 'number' ? String(x) : ''
const link = (x: unknown) => typeof x === 'string' && x.length < 2000 && /^https?:\/\//i.test(x) ? x : null
const when = (x: unknown) => typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null
const arr = (x: unknown): any[] => Array.isArray(x) ? x : [], head = (x: unknown) => /^refs\/heads\/(.+)$/.exec(str(x))?.[1]
const path = (s: string) => s.split('/').map(encodeURIComponent).join('/')
const commit = (id: unknown, text: unknown, url: unknown, author: unknown, at: unknown) => ({ id: str(id, 64), text: str(text, 5000), url: link(url), author: str(author, 80) || null, at: when(at) })
export function read(kind: Kind, b: any): News {
  const out: News = { repo: { name: '', url: null }, branches: [], commits: [], pr: null }
  if (kind === 'github') {
    const r = b?.repository, pr = b?.pull_request, br = head(b?.ref), root = link(r?.html_url); out.repo = { name: str(r?.full_name), url: root }
    if (pr) out.pr = { no: str(pr.number), title: str(pr.title), branch: str(pr.head?.ref), url: link(pr.html_url), state: pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open', author: str(pr.user?.login, 80) || null }
    else if (br) { out.branches = [{ name: br, url: root && `${root}/tree/${path(br)}`, gone: b.deleted === true }]; out.commits = arr(b.commits).map(c => commit(c?.id, c?.message, c?.url, c?.author?.name, c?.timestamp)) }
  } else if (kind === 'gitlab') {
    const r = b?.project, m = b?.object_attributes, br = head(b?.ref), root = link(r?.web_url); out.repo = { name: str(r?.path_with_namespace), url: root }
    if (b?.object_kind === 'merge_request' && m) out.pr = { no: str(m.iid), title: str(m.title), branch: str(m.source_branch), url: link(m.url), state: m.state === 'merged' ? 'merged' : m.state === 'closed' ? 'closed' : m.draft || m.work_in_progress ? 'draft' : 'open', author: str(b.user?.name, 80) || null }
    else if (b?.object_kind === 'push' && br) { out.branches = [{ name: br, url: root && `${root}/-/tree/${path(br)}`, gone: /^0+$/.test(str(b.after)) }]; out.commits = arr(b.commits).map(c => commit(c?.id, c?.message, c?.url, c?.author?.name, c?.timestamp)) }
  } else {
    const r = b?.repository, pr = b?.pullrequest, html = (x: any) => link(x?.links?.html?.href); out.repo = { name: str(r?.full_name), url: html(r) }
    if (pr) out.pr = { no: str(pr.id), title: str(pr.title), branch: str(pr.source?.branch?.name), url: html(pr), state: pr.state === 'MERGED' ? 'merged' : pr.state === 'DECLINED' || pr.state === 'SUPERSEDED' ? 'closed' : pr.draft ? 'draft' : 'open', author: str(pr.author?.display_name, 80) || null }
    else for (const x of arr(b?.push?.changes)) {
      const n = x?.new, o = x?.old; if ((n ?? o)?.type !== 'branch') continue
      out.branches.push({ name: str((n ?? o).name), url: html(n), gone: !n }); if (n) out.commits.push(...arr(x.commits).map(c => commit(c?.hash, c?.message, html(c), c?.author?.user?.display_name ?? str(c?.author?.raw).replace(/\s*<.*$/, ''), c?.date)))
    }
  }
  out.commits = out.commits.filter(c => c.id).slice(-100); out.branches = out.branches.filter(x => x.name).slice(0, 50); if (out.pr && !out.pr.no) out.pr = null
  return out
}
// "feature/web-12-login" dan "WEB-12: betulkan" sama-sama merujuk WEB-12.
export const codes = (key: string, ...texts: string[]) => [...new Set(texts.flatMap(t => [...t.matchAll(new RegExp(`(?<![A-Za-z0-9])${key}-(\\d{1,8})(?!\\d)`, 'gi'))].map(m => +m[1])))].filter(n => n > 0).slice(0, 50)
