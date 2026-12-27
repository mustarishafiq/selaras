// Jawapan Jira, Trello dan Asana yang direka mengikut bentuk API mereka.
const doc = (...t: string[]) => ({ type: 'doc', content: t.map(x => ({ type: 'paragraph', content: [{ type: 'text', text: x }] })) }), oid = (n: number) => '65a1b2c3' + String(n).padStart(16, '0')
const list = (d: any) => Response.json(d)
export const fakeLog: { url: string; auth: string }[] = []
export const fake = async (url: string, init: RequestInit): Promise<Response> => {
  const u = new URL(url), h = init.headers as Record<string, string>, q = u.searchParams, at = u.pathname; fakeLog.push({ url, auth: h.authorization })
  if (h.authorization.includes('salah') || Buffer.from(h.authorization.replace('Basic ', ''), 'base64').toString().includes('salah')) return Response.json({}, { status: 401 })
  if (u.host.endsWith('atlassian.net')) {
    if (at.endsWith('/project/search')) return list(q.get('startAt') === '0' ? { isLast: false, values: [{ key: 'APP', name: 'Aplikasi mobile' }] } : { isLast: true, values: [{ key: 'OPS', name: 'Operasi' }] })
    if (at.endsWith('/field')) return list([{ id: 'summary', name: 'Summary', custom: false }, { id: 'cf1', name: 'Sprint', custom: true, schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } }, { id: 'cf2', name: 'Story point estimate', custom: true }, { id: 'cf3', name: 'Start date', custom: true }])
    const i = (n: number, summary: string, st: string, cat: string, x: any = {}) => ({ key: 'APP-' + n, fields: { summary, status: { name: st, statusCategory: { key: cat } }, issuetype: { name: 'Task' }, created: '2026-11-0' + n + 'T09:00:00.000+0800', labels: [], ...x } })
    if (!q.get('nextPageToken')) return list({ nextPageToken: 'p2', issues: [i(1, 'Skrin log masuk', 'Code review', 'indeterminate', { description: { type: 'doc', content: [doc('Guna PIN.').content[0], { type: 'bulletList', content: [{ type: 'listItem', content: doc('iOS').content }, { type: 'listItem', content: doc('Android').content }] }] }, assignee: { displayName: 'Dee', emailAddress: 'DANIAL@contoh.test' }, priority: { name: 'Highest' }, duedate: '2026-12-30', cf2: 5, cf3: '2026-12-20', timeoriginalestimate: 5400, labels: ['app'], comment: { comments: [{ author: { displayName: 'Sarah Lee' }, created: '2026-11-02T10:00:00.000+0800', body: doc('Reka bentuk sudah lulus.') }] } }), i(2, 'Uji PIN', 'Backlog', 'new', { parent: { key: 'APP-1' }, assignee: { displayName: 'Orang Luar' } })] })
    return list({ nextPageToken: 'p2', issues: [i(3, 'Ikon app', 'Released', 'done', { resolutiondate: '2026-11-20T09:00:00.000+0800' })] }) // token berulang: mesti berhenti
  }
  if (u.host === 'api.trello.com') {
    if (at.endsWith('/members/me/boards')) return list(Array.from({ length: 10 }, (_, n) => ({ id: oid(n), name: n ? `Board ${n}` : 'Kempen raya' })))
    const b: any = board; return list(at.endsWith('/lists') ? b.lists : at.endsWith('/cards') ? b.cards : at.endsWith('/checklists') ? b.checklists : at.endsWith('/members') ? b.members : at.endsWith('/actions') ? b.actions : at.endsWith('/customFields') ? b.customFields : { name: b.name })
  }
  const t = (gid: string, name: string, x: any = {}) => ({ gid, name, completed: false, memberships: [{ project: { gid: '900' }, section: { name: 'Minggu ini' } }], num_subtasks: 0, tags: [], created_at: '2026-11-01T01:00:00.000Z', permalink_url: 'https://app.asana.com/0/900/' + gid, ...x })
  if (at.endsWith('/users/me')) return list({ data: { workspaces: [{ gid: '1', name: 'Pejabat' }] } })
  if (at.endsWith('/projects')) return list({ data: [{ gid: '900', name: 'Pelancaran' }], next_page: null })
  if (at.endsWith('/subtasks')) return list({ data: [t('13', 'Semak ejaan', { memberships: [], completed: true, completed_at: '2026-11-05T01:00:00.000Z' })], next_page: null })
  if (at.endsWith('/tasks')) return list(q.get('offset') ? { data: [t('12', 'Tempah dewan')], next_page: null } : { data: [t('11', 'Tulis siaran media', { num_subtasks: 1, notes: 'Satu muka', due_on: '2026-12-29', assignee: { name: 'Dee', email: 'danial@contoh.test' }, custom_fields: [{ name: 'Priority', display_value: 'High' }, { name: 'Bajet', resource_subtype: 'number', number_value: 500, display_value: '500' }] })], next_page: { offset: 'o2' } })
  return list({ data: { name: 'Pelancaran' } })
}
export const board = {
  name: 'Kempen raya', lists: [{ id: 'l1', name: 'Idea', closed: false }, { id: 'l2', name: 'Reka bentuk', closed: false }, { id: 'l3', name: 'Done', closed: false }, { id: 'l4', name: 'Lama', closed: true }], members: [{ id: 'm1', fullName: 'Danial Hakim' }], customFields: [{ id: 'f1', name: 'Saluran', options: [{ id: 'o1', value: { text: 'Instagram' } }] }],
  cards: [{ id: oid(1), name: 'Poster utama', desc: 'Saiz A2', idList: 'l2', idMembers: ['m1'], labels: [{ name: 'Cetak' }, { name: '', color: 'red' }], due: '2026-12-29T20:00:00.000Z', shortUrl: 'https://trello.com/c/abc', customFieldItems: [{ idCustomField: 'f1', idValue: 'o1' }] }, { id: oid(2), name: 'Video pendek', desc: '', idList: 'l1', idMembers: [], labels: [] }, { id: oid(3), name: 'Senarai tetamu', desc: '', idList: 'l3', idMembers: [], labels: [] }, { id: oid(4), name: 'Kad lama', idList: 'l4' }, { id: oid(5), name: 'Diarkibkan', idList: 'l1', closed: true }],
  checklists: [{ id: 'c1', idCard: oid(1), name: 'Semak', checkItems: [{ id: 'k1', name: 'Logo betul', state: 'complete' }, { id: 'k2', name: 'Tarikh betul', state: 'incomplete' }] }], actions: [{ type: 'commentCard', date: '2026-11-03T02:00:00.000Z', memberCreator: { fullName: 'Aina Zulkifli' }, data: { text: 'Guna warna hijau.', card: { id: oid(1) } } }, { type: 'updateCard', data: {} }],
}
