import type { Fix, Progress, Report } from '../../src/shared/types'
export type { Call, Change, Claim, Fix, Progress, Question, Report, Row, Source, SourceKind } from '../../src/shared/types'

export type Input = Report['input'] & { unplug?: string[] }
export type Check = Input | { id: string; sourceId?: string }
export type Choices = Record<string, number>
export type Frequency = 'hour' | 'day' | 'off'
export const mock = new URLSearchParams(location.search).get('mock') === '1'

export function safeUrl(value: string) {
  try {
    const url = new URL(value)
    if (['https:', 'http:'].includes(url.protocol)) return url.href
  } catch { /* Pasted sources have no URL. */ }
}

export function endpoint(route: string, id: string) {
  return location.origin + '/api/' + route + '?id=' + encodeURIComponent(id)
}

async function request(url: string, body?: unknown, signal?: AbortSignal) {
  const res = await fetch(url, { signal, ...(body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : {}) })
  if (!res.ok) {
    const details = await res.json().catch(() => null)
    throw new Error(details?.error || 'The check service did not respond. Try again in a moment.')
  }
  return res
}

export async function getReport(id: string, signal: AbortSignal): Promise<Report> {
  if (mock) return (await import('./mock')).sample(id)
  return (await request(endpoint('report', id), undefined, signal)).json()
}

export async function fixes(report: Report, choices: Choices, signal: AbortSignal): Promise<Fix[]> {
  if (mock) return (await import('./mock')).replacements(report, choices)
  const res = await request('/api/fix', { id: report.id, choices }, signal)
  return (await res.json()).fixes
}

export async function watch(report: Report, every: Frequency): Promise<Report> {
  if (mock) return (await import('./mock')).schedule(report, every)
  return (await request('/api/watch', { id: report.id, every })).json()
}

export async function* stream(input: Check, signal: AbortSignal): AsyncGenerator<Progress> {
  if (mock) {
    yield* (await import('./mock')).replay(input, signal)
    return
  }
  const response = await request('/api/' + ('id' in input ? 'recheck' : 'check'), input, signal)
  if (!response.body) throw new Error('No check data arrived. Try again.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += value || ''
      const lines = buffer.split('\n')
      buffer = done ? '' : lines.pop()!
      for (const line of lines) if (line.trim()) yield JSON.parse(line)
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function merge<T extends { id: string }>(all: T[], item: T) {
  const index = all.findIndex(x => x.id === item.id)
  return index === -1 ? all.concat(item) : all.map((x, i) => i === index ? item : x)
}

export function update(report: Report, event: Progress): Report {
  switch (event.type) {
    case 'source': return { ...report, sources: merge(report.sources, event.source) }
    case 'claims': return { ...report, claims: event.claims.reduce(merge, report.claims) }
    case 'subject': return { ...report, subject: event.subject }
    case 'call': return { ...report, calls: merge(report.calls, event.call) }
    case 'question': return { ...report, questions: merge(report.questions, event.question) }
    default: return report
  }
}
