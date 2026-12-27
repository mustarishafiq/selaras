// Pembantu AI: model yang boleh dipilih dan harganya (USD untuk sejuta token).
export const MODELS = {
  opus: { name: 'Claude Opus 5.6', id: 'claude-opus-5-6', router: 'anthropic/claude-opus-5.6', in: 4, out: 20, read: .2, write: 5 },
  sonnet: { name: 'Claude Sonnet 5.6', id: 'claude-sonnet-5-6', router: 'anthropic/claude-sonnet-5.6', in: 2, out: 10, read: .1, write: 2.5 },
  haiku: { name: 'Claude Haiku 5.5', id: 'claude-haiku-5-5', router: 'anthropic/claude-haiku-5.5', in: .1, out: .5, read: .01, write: .125 },
} as const
export type Model = keyof typeof MODELS
export const MODEL_KEYS = Object.keys(MODELS) as Model[]
export const MAX_TEXT = 30_000
export type AiTask = { title: string; description: string; who: number | null; start: string | null; due: string | null; priority: number; after: number[]; quote: string }
export type AiDraft = { note: string; decisions: string[]; questions: string[]; tasks: AiTask[] }
type Used = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
// `other` bila penyedia menjawab dengan model gantian: guna harga yang lebih tinggi supaya kos tidak dikurangkan.
export const cost = (m: Model, u: Used, other = false) => { const p = other ? { in: 5, out: 25, read: .5, write: 6.25 } : MODELS[m]; return (u.input_tokens * p.in + u.output_tokens * p.out + (u.cache_read_input_tokens ?? 0) * p.read + (u.cache_creation_input_tokens ?? 0) * p.write) / 1e6 }
export const usd = (n: number) => 'US$' + (n > 0 && n < .01 ? n.toFixed(4) : n.toFixed(2))
