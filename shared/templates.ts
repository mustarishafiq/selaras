export type Category = 'todo' | 'doing' | 'done'
export type FieldKind = 'text' | 'number' | 'money' | 'date' | 'select' | 'checkbox'
type S = { name: string; category: Category; approval?: boolean; blockSelf?: boolean; next?: number[] }
type F = { name: string; kind: FieldKind; options?: string[]; required?: boolean }
export type Template = {
  id: string; name: string; about: string; color: string; itemName: string; types: string[]
  modules: string[]; view: string; private?: boolean; intake?: boolean; statuses: S[]; fields: F[]
}
export const VIEWS = [
  ['board', 'Papan'], ['list', 'Senarai'], ['calendar', 'Kalendar'], ['timeline', 'Garis masa'], ['sprint', 'Sprint'], ['release', 'Versi'], ['time', 'Masa'], ['docs', 'Dokumen'], ['report', 'Laporan'],
] as const
export const COLORS = ['#007F6D', '#5347D9', '#B4550A', '#D0401F', '#8436B8', '#0B739C', '#4F7400', '#BE2A5C']
export const PRIORITIES = ['Rendah', 'Biasa', 'Tinggi', 'Segera'] as const
export const DEFAULT_ALERTS = { due_soon: true, overdue: true, escalate_days: 2, stale_days: 5, over_time: true }

export const TEMPLATES: Template[] = [
  { id: 'umum', name: 'Umum', about: 'Ringkas, untuk mana-mana team', color: COLORS[0], itemName: 'Task', types: ['Task'],
    modules: ['board', 'list', 'calendar', 'timeline', 'time', 'docs', 'report'], view: 'board',
    statuses: [{ name: 'Belum mula', category: 'todo' }, { name: 'Sedang buat', category: 'doing' }, { name: 'Siap', category: 'done' }], fields: [] },
  { id: 'it', name: 'IT & software', about: 'Sprint, backlog, bug dan release', color: COLORS[1], itemName: 'Task', types: ['Task', 'Feature', 'Bug', 'Epic'],
    modules: ['board', 'list', 'sprint', 'release', 'timeline', 'time', 'docs', 'report'], view: 'board',
    statuses: [{ name: 'Backlog', category: 'todo' }, { name: 'Sedang bina', category: 'doing' }, { name: 'Review', category: 'doing' }, { name: 'Testing', category: 'doing' }, { name: 'Siap', category: 'done' }],
    fields: [{ name: 'Environment', kind: 'select', options: ['Production', 'Staging', 'Development'] } ] },
  { id: 'marketing', name: 'Marketing', about: 'Content calendar dan kelulusan design', color: COLORS[2], itemName: 'Content', types: ['Content', 'Design', 'Iklan', 'Event'],
    modules: ['board', 'calendar', 'list', 'timeline', 'time', 'docs', 'report'], view: 'calendar',
    statuses: [{ name: 'Idea', category: 'todo' }, { name: 'Sedang buat', category: 'doing' }, { name: 'Diluluskan', category: 'doing', approval: true, next: [1, 3] }, { name: 'Diterbitkan', category: 'done' }],
    fields: [{ name: 'Saluran', kind: 'select', options: ['Facebook', 'Instagram', 'TikTok', 'Website', 'Lain-lain'] }, { name: 'Bajet', kind: 'money' }] },
  { id: 'finance', name: 'Finance', about: 'Tuntutan dan bayaran dengan kelulusan', color: COLORS[4], itemName: 'Tuntutan', types: ['Tuntutan', 'Invois', 'Bayaran'],
    modules: ['board', 'list', 'docs', 'report'], view: 'list', private: true, intake: true,
    statuses: [{ name: 'Tuntutan baru', category: 'todo', next: [1] }, { name: 'Semakan', category: 'doing', next: [0, 2] }, { name: 'Diluluskan', category: 'doing', approval: true, blockSelf: true, next: [3] }, { name: 'Dibayar', category: 'done', next: [2] }],
    fields: [{ name: 'Jumlah', kind: 'money', required: true }, { name: 'Tarikh resit', kind: 'date' }, { name: 'Kategori', kind: 'select', options: ['Perjalanan', 'Makan', 'Peralatan', 'Lain-lain'] }] },
  { id: 'hr', name: 'HR', about: 'Pengambilan, onboarding dan permohonan staff', color: COLORS[3], itemName: 'Kes', types: ['Calon', 'Onboarding', 'Permohonan'],
    modules: ['board', 'list', 'calendar', 'docs', 'report'], view: 'board', private: true, intake: true,
    statuses: [{ name: 'Baru', category: 'todo' }, { name: 'Dalam proses', category: 'doing' }, { name: 'Menunggu maklumat', category: 'doing' }, { name: 'Selesai', category: 'done' }],
    fields: [{ name: 'Jabatan', kind: 'text' }, { name: 'Tarikh berkuat kuasa', kind: 'date' }] },
  { id: 'support', name: 'Support', about: 'Aduan dan permintaan bantuan', color: COLORS[5], itemName: 'Ticket', types: ['Masalah', 'Permintaan', 'Soalan'],
    modules: ['list', 'board', 'time', 'docs', 'report'], view: 'list', intake: true,
    statuses: [{ name: 'Baru', category: 'todo' }, { name: 'Sedang dibantu', category: 'doing' }, { name: 'Menunggu pemohon', category: 'doing' }, { name: 'Selesai', category: 'done' }],
    fields: [{ name: 'Lokasi atau sistem', kind: 'text' }] },
  { id: 'ops', name: 'Operations', about: 'Kerja harian, vendor dan penyelenggaraan', color: COLORS[6], itemName: 'Kerja', types: ['Kerja', 'Vendor', 'Penyelenggaraan'],
    modules: ['board', 'list', 'timeline', 'calendar', 'time', 'docs', 'report'], view: 'board',
    statuses: [{ name: 'Dirancang', category: 'todo' }, { name: 'Sedang jalan', category: 'doing' }, { name: 'Semakan', category: 'doing' }, { name: 'Selesai', category: 'done' }],
    fields: [{ name: 'Lokasi', kind: 'text' }, { name: 'Kos', kind: 'money' }] },
]
