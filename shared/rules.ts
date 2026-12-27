// Automation: satu pencetus, syarat pilihan, dan sehingga lima tindakan.
export const EVENTS = ['created', 'status', 'blocked', 'subs', 'rejected', 'soon', 'late'] as const
export type Event = typeof EVENTS[number]
export const ROLES = ['assignee', 'reporter', 'lead'] as const
export type Who = number | typeof ROLES[number]
export type Act =
  | { kind: 'assign'; who: Who } | { kind: 'notify'; who: Who[]; text: string } | { kind: 'status'; status_id: number } | { kind: 'priority'; value: number }
  | { kind: 'due_in'; days: number } | { kind: 'comment'; text: string } | { kind: 'create'; to: number | 'sub'; title: string; who: Who | null; days: number | null }
export type Cond = { k: 'type'; v: string[] } | { k: 'priority'; v: number[] } | { k: 'assignee'; v: (number | 'none')[] } | { k: 'field'; id: string; op: 'is' | 'gt' | 'lt' | 'set' | 'empty'; v: string | number | boolean | null }
export type Auto = { id: number; name: string; event: Event; status_id: number | null; days: number; conds: Cond[]; acts: Act[]; enabled: boolean }
export const timed = (e: string) => e === 'soon' || e === 'late'
const blank = (v: unknown) => v === undefined || v === null || v === ''
export const matches = (conds: Cond[], i: any) => conds.every(c => {
  if (c.k === 'type') return c.v.includes(i.type)
  if (c.k === 'priority') return c.v.includes(i.priority)
  if (c.k === 'assignee') return c.v.includes(i.assignee_id ?? 'none')
  const v = i.vals?.[c.id]
  if (c.op === 'empty') return blank(v); if (c.op === 'set') return !blank(v)
  if (c.op === 'is') return typeof c.v === 'boolean' ? !!v === c.v : v === c.v
  return !blank(v) && !blank(c.v) && (c.op === 'gt' ? v > c.v! : v < c.v!)
})
export const fill = (s: string, i: any) => s.replace(/\{(tajuk|kod|penerima|title|code|assignee)\}/g, (_, k) => k === 'tajuk' || k === 'title' ? i.title : k === 'kod' || k === 'code' ? i.code : i.assignee_name ?? '-')
