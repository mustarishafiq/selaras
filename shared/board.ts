// Kad pada papan pantau. Setiap kad membawa tapisannya sendiri, jadi papan yang dikongsi tidak bergantung pada tapisan peribadi.
import type { Query } from './filter.ts'
import { QUICK } from './filter.ts'
export const KINDS = ['number', 'list', 'status', 'flow', 'load', 'health', 'attention', 'sprints'] as const
export type Kind = typeof KINDS[number]
export type Card = { id: string; kind: Kind; w: 1 | 2 | 4; title?: string; color?: string; query?: Query; projects?: number[] }
// Papan asal, sebelum orang itu menyusun papannya sendiri.
export const START: Card[] = [
  { id: 'a', kind: 'number', w: 1, title: 'Lewat', color: '#D0401F', query: QUICK.late }, { id: 'b', kind: 'number', w: 1, title: '7 hari ini', color: '#5347D9', query: QUICK.week },
  { id: 'c', kind: 'number', w: 1, title: 'Tersekat', color: '#B4550A', query: QUICK.stuck }, { id: 'd', kind: 'number', w: 1, title: 'Belum ada penerima', color: '#0B739C', query: QUICK.free },
  { id: 'e', kind: 'health', w: 2 }, { id: 'f', kind: 'load', w: 2 }, { id: 'g', kind: 'attention', w: 4 },
]
