// Penyedia AI palsu untuk ujian: menjawab dalam bentuk SSE yang sama seperti Messages API.
export type Mode = 'ok' | 'key' | 'money' | 'refusal' | 'schema' | 'schema-once' | 'max' | 'junk'
export function fakeAi(o: { draft: () => any; delay?: number }) {
  const st = { delay: o.delay ?? 0, mode: 'ok' as Mode, calls: [] as any[], urls: [] as string[], usage: { input_tokens: 1000, output_tokens: 2000 } }
  const f = (async (u: any, i: any) => {
    const b = JSON.parse(String(i.body)); st.calls.push(b); st.urls.push(String(u)); if (i.signal?.aborted) throw new Error('aborted')
    const bad = (status: number, type: string, message: string) => Response.json({ type: 'error', error: { type, message } }, { status, headers: { 'x-should-retry': 'false' } })
    if (st.mode === 'key') return bad(401, 'authentication_error', 'invalid x-api-key'); if (st.mode === 'money') return bad(400, 'invalid_request_error', 'Your credit balance is too low to access the API.')
    const msg = { id: 'msg_1', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...st.usage, output_tokens: 1 } }
    if (!b.stream) return Response.json({ ...msg, content: [{ type: 'text', text: 'Hai' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 3 } })
    let stop = 'end_turn', text = JSON.stringify(o.draft())
    if (st.mode === 'refusal') { stop = 'refusal'; text = '' } if (st.mode === 'max') { stop = 'max_tokens'; text = text.slice(0, 40) } if (st.mode === 'junk') text = '{"note":1}'
    if (st.mode === 'schema' || st.mode === 'schema-once') { stop = 'schema_enforcement_failed'; text = text.slice(0, 60); if (st.mode === 'schema-once') st.mode = 'ok' }
    const enc = new TextEncoder(), ev = (type: string, d: object) => enc.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)
    return new Response(new ReadableStream({ async start(c) {
      c.enqueue(ev('message_start', { message: msg })); c.enqueue(ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }))
      for (let k = 0; k < text.length; k += 60) { if (st.delay) await new Promise(r => setTimeout(r, st.delay)); c.enqueue(ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(k, k + 60) } })) }
      c.enqueue(ev('content_block_stop', { index: 0 })); c.enqueue(ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: st.usage.output_tokens } })); c.enqueue(ev('message_stop', {})); c.close()
    } }), { headers: { 'content-type': 'text/event-stream' } })
  }) as typeof fetch
  return { fetch: f, st }
}
