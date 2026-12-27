// Satu sumber untuk API awam: halaman dokumentasi, openapi.json dan ujian semuanya membaca senarai ini.
export const PRIO = ['low', 'normal', 'high', 'urgent'] as const
export const EVENTS = ['item.created', 'item.updated', 'item.status_changed', 'comment.created', 'approval.requested', 'approval.decided', 'item.deleted'] as const
export type Event = typeof EVENTS[number]
export const EVENT_NAMES: Record<Event, string> = { 'item.created': 'Kerja baru dicipta', 'item.status_changed': 'Status berubah', 'item.updated': 'Maklumat lain berubah', 'comment.created': 'Komen baru', 'approval.requested': 'Kelulusan diminta', 'approval.decided': 'Kelulusan diputuskan', 'item.deleted': 'Kerja dipadam' }
export const RATE = 120, PAGE = 200

type Par = { name: string; type: string; about: string; must?: boolean }
export type End = { id: string; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; title: string; about?: string; query?: Par[]; body?: Par[]; send?: object; back: object; code?: number }
const person = { id: 2, name: 'Danial Hakim', email: 'danial@syarikat.com' }, project = { id: 1, key: 'WEB', name: 'Website baru' }
export const ITEM = {
  id: 41, code: 'WEB-12', url: 'https://selaras.syarikat.com/p/1?kerja=41', project, title: 'Betulkan login', description: '', type: 'Bug', status: { id: 3, name: 'Sedang dibuat', category: 'doing' }, priority: 'high', assignee: person, reporter: person,
  parent: null, sprint: null, release: null, start_date: '2027-01-04', due_date: '2027-01-08', points: 3, estimate_minutes: 240, spent_minutes: 90, labels: ['login'], blocked: null, approval_pending: false, fields: { Environment: 'Production' },
  created_at: '2027-01-02T03:10:00.000Z', updated_at: '2027-01-04T01:22:00.000Z', done_at: null,
}
const comment = { id: 7, text: 'Sudah diuji.', author: person, shared: false, created_at: '2027-01-04T02:00:00.000Z' }
const WRITE: Par[] = [
  { name: 'title', type: 'string', about: 'Tajuk kerja' }, { name: 'description', type: 'string', about: 'Penerangan' }, { name: 'type', type: 'string', about: 'Salah satu jenis kerja project itu' },
  { name: 'status', type: 'string | number', about: 'Nama atau id status. Aliran kerja dan kelulusan project tetap dipatuhi' }, { name: 'priority', type: 'low | normal | high | urgent', about: 'Keutamaan' },
  { name: 'assignee', type: 'string | number | null', about: 'Email atau id orang. null untuk kosongkan' }, { name: 'start_date', type: 'YYYY-MM-DD | null', about: 'Tarikh mula' }, { name: 'due_date', type: 'YYYY-MM-DD | null', about: 'Tarikh siap' },
  { name: 'fields', type: 'object', about: 'Field project mengikut nama, contohnya {"Jumlah": 1200}' }, { name: 'labels', type: 'string[]', about: 'Menggantikan semua label' }, { name: 'parent', type: 'string | null', about: 'Kod kerja induk, untuk subtask' },
  { name: 'sprint', type: 'string | number | null', about: 'Nama atau id sprint' }, { name: 'release', type: 'string | number | null', about: 'Nama atau id versi' }, { name: 'points', type: 'number | null', about: 'Story point' },
  { name: 'estimate_minutes', type: 'number | null', about: 'Anggaran masa dalam minit' }, { name: 'blocked', type: 'string | null', about: 'Sebab tersekat. null kalau tidak lagi tersekat' },
]
export const API: End[] = [
  { id: 'items-list', method: 'GET', path: '/items', title: 'Senarai kerja', about: 'Disusun mengikut id. Kalau next bukan null, hantar nilainya sebagai after untuk halaman seterusnya.', query: [
    { name: 'project', type: 'string', about: 'Kod project, contohnya WEB' }, { name: 'state', type: 'open | done', about: 'Belum siap atau sudah siap' }, { name: 'status', type: 'string', about: 'Nama status' }, { name: 'assignee', type: 'string', about: 'Email, me atau none' },
    { name: 'q', type: 'string', about: 'Teks dalam tajuk, atau kod kerja' }, { name: 'due_before', type: 'YYYY-MM-DD', about: 'Tarikh siap pada atau sebelum' }, { name: 'due_after', type: 'YYYY-MM-DD', about: 'Tarikh siap pada atau selepas' },
    { name: 'updated_since', type: 'ISO 8601', about: 'Hanya kerja yang berubah sejak masa ini' }, { name: 'limit', type: 'number', about: 'Bilangan setiap halaman, 1 hingga 200. Biasanya 50' }, { name: 'after', type: 'number', about: 'Nilai next daripada halaman sebelumnya' }], back: { data: [ITEM], next: 41 } },
  { id: 'items-create', method: 'POST', path: '/items', title: 'Cipta kerja', body: [{ name: 'project', type: 'string', about: 'Kod project, contohnya WEB', must: true }, { ...WRITE[0], must: true }, ...WRITE.slice(1)], send: { project: 'WEB', title: 'Betulkan login', assignee: 'danial@syarikat.com', priority: 'high', due_date: '2027-01-08' }, back: ITEM, code: 201 },
  { id: 'items-get', method: 'GET', path: '/items/{code}', title: 'Satu kerja', back: ITEM },
  { id: 'items-update', method: 'PATCH', path: '/items/{code}', title: 'Ubah kerja', about: 'Hantar hanya apa yang berubah. Kalau status itu perlukan kelulusan, status kekal dan approval_pending menjadi true.', body: WRITE, send: { status: 'Siap' }, back: { ...ITEM, status: { id: 5, name: 'Siap', category: 'done' }, done_at: '2027-01-05T08:00:00.000Z' } },
  { id: 'items-delete', method: 'DELETE', path: '/items/{code}', title: 'Padam kerja', about: 'Hanya untuk pencipta kerja, ketua project atau admin.', back: { ok: true } },
  { id: 'comments-list', method: 'GET', path: '/items/{code}/comments', title: 'Senarai komen', back: { data: [comment] } },
  { id: 'comments-create', method: 'POST', path: '/items/{code}/comments', title: 'Tulis komen', body: [{ name: 'text', type: 'string', about: 'Isi komen', must: true }, { name: 'shared', type: 'boolean', about: 'Tetamu project turut nampak komen ini' }], send: { text: 'Sudah diuji.' }, back: comment, code: 201 },
  { id: 'projects-list', method: 'GET', path: '/projects', title: 'Senarai project', back: { data: [{ ...project, archived: false }] } },
  { id: 'projects-get', method: 'GET', path: '/projects/{key}', title: 'Satu project', about: 'Termasuk jenis kerja, status, field, sprint, versi dan orang yang boleh ditugaskan.', back: { ...project, archived: false, types: ['Task', 'Bug'], statuses: [ITEM.status], fields: [{ id: 4, name: 'Environment', kind: 'select', required: false, options: ['Production', 'Staging'] }], sprints: [{ id: 2, name: 'Sprint 2', state: 'active' }], releases: [{ id: 1, name: '1.2.0', released_on: null }], people: [person] } },
  { id: 'members-list', method: 'GET', path: '/members', title: 'Senarai ahli', back: { data: [{ ...person, role: 'member' }] } },
  { id: 'me', method: 'GET', path: '/me', title: 'Semak kunci', about: 'Cara paling mudah untuk menguji kunci anda.', back: { user: { ...person, role: 'member' }, company: { id: 1, name: 'Syarikat Contoh' }, access: 'write' } },
]
export const HOOK = { id: 'evt_5102', event: 'item.status_changed', at: '2027-01-05T08:00:00.000Z', company: { id: 1, name: 'Syarikat Contoh' }, actor: person, item: { ...ITEM, status: { id: 5, name: 'Siap', category: 'done' }, done_at: '2027-01-05T08:00:00.000Z' }, changes: { status: { from: ITEM.status, to: { id: 5, name: 'Siap', category: 'done' } } } }

// Bentuk OpenAPI untuk Postman, n8n, Make dan alat lain.
const typeOf = (t: string): object => {
  const one = (x: string): object => x === 'null' ? { type: 'null' } : x === 'YYYY-MM-DD' ? { type: 'string', format: 'date' } : x === 'ISO 8601' ? { type: 'string', format: 'date-time' } : x === 'string[]' ? { type: 'array', items: { type: 'string' } } : ['string', 'number', 'object'].includes(x) ? { type: x } : { type: 'string', enum: [x] }
  const all = t.split(' | '); return all.length === 1 ? one(t) : all.every(x => /^[a-z]+$/.test(x) && !['string', 'number', 'null', 'object'].includes(x)) ? { type: 'string', enum: all } : { anyOf: all.map(one) }
}
const shape = (x: unknown): object => x === null ? {} : Array.isArray(x) ? { type: 'array', items: x.length ? shape(x[0]) : {} } : typeof x === 'object' ? { type: 'object', properties: Object.fromEntries(Object.entries(x!).map(([k, v]) => [k, shape(v)])) } : { type: typeof x }
export function openapi(base: string, t: (s: string) => string) {
  const paths: Record<string, any> = {}
  for (const e of API) {
    const path = [...e.path.matchAll(/\{(\w+)\}/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }))
    ;(paths[e.path] ??= {})[e.method.toLowerCase()] = {
      operationId: e.id, summary: t(e.title), ...(e.about ? { description: t(e.about) } : {}), parameters: [...path, ...(e.query ?? []).map(q => ({ name: q.name, in: 'query', description: t(q.about), schema: typeOf(q.type) }))],
      ...(e.body ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, properties: Object.fromEntries(e.body.map(b => [b.name, { ...typeOf(b.type), description: t(b.about) }])), required: e.body.filter(b => b.must).map(b => b.name) }, example: e.send } } } } : {}),
      responses: { [e.code ?? 200]: { description: 'OK', content: { 'application/json': { schema: shape(e.back), example: e.back } } }, default: { description: t('Ralat'), content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' } } } } } } },
    }
    if (!(e.body && e.body.some(b => b.must)) && paths[e.path][e.method.toLowerCase()].requestBody) delete paths[e.path][e.method.toLowerCase()].requestBody.content['application/json'].schema.required
  }
  return { openapi: '3.1.0', info: { title: 'Selaras API', version: '1' }, servers: [{ url: base + '/api/v1' }], security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } } }, paths }
}
