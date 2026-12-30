import type { Fix, Progress, Report } from '../../src/shared/types'
export type { Call, Change, Claim, Fix, Progress, Question, Report, Row, Source, SourceKind } from '../../src/shared/types'

export type Announcement = { label: string; text: string; from?: 'organiser' | 'someone' }
export type Input = { url?: string; pasted?: Announcement[]; unplug?: string[] }
export type Check = Input | { id: string; sourceId?: string } | { from: string; unplug: string[] }
export type Choices = Record<string, number>
export type Frequency = 'hour' | 'day' | 'off'
export const mock = new URLSearchParams(location.search).get('mock') === '1'
const params = new URLSearchParams(location.search)
export const replay = (import.meta.env.DEV || ['localhost','127.0.0.1','[::1]'].includes(location.hostname))
  && location.pathname === '/' && params.get('replay') === '1'

export class ServiceError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export function sessionKey(value?: string) {
  try {
    if (value !== undefined) {
      if (value) sessionStorage.setItem('produck-key', value)
      else sessionStorage.removeItem('produck-key')
    }
    return sessionStorage.getItem('produck-key') || ''
  } catch { return '' }
}

export function safeUrl(value: string) {
  try {
    const url = new URL(value)
    if (['https:', 'http:'].includes(url.protocol)) return url.href
  } catch { /* Pasted sources have no URL. */ }
}

export function endpoint(route: string, id: string) {
  return location.origin + '/api/' + route + '?id=' + encodeURIComponent(id)
}

function reportKey(id: string, key?: string) {
  try {
    const name = 'duck-key:' + id
    if (key) localStorage.setItem(name, key)
    return localStorage.getItem(name)
  } catch { return null }
}

async function request(url: string, body?: unknown, signal?: AbortSignal, id?: string) {
  const key = url === '/api/check' || url === '/api/recheck' ? sessionKey() : ''
  const owner = id && reportKey(id)
  const res = await fetch(url, { signal, ...(body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...key && { 'x-produck-key': key },
      ...owner && { 'x-report-key': owner } }, body: JSON.stringify(body)
  } : {}) })
  if (!res.ok) {
    const details = await res.json().catch(() => null)
    throw new ServiceError(details?.error || (res.status === 429 ? 'The check limit has been reached.' : 'The check service did not respond. Try again in a moment.'), res.status)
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
  const result = await (await request('/api/watch', { id: report.id, every }, undefined, report.id)).json()
  reportKey(result.report.id, result.key)
  return result.report
}

export async function* stream(input: Check, signal: AbortSignal): AsyncGenerator<Progress> {
  if (replay && !Object.keys(input).length) {
    const recording = (await import('./mock/run.ndjson?raw')).default
    const start = performance.now()
    const speed = params.get('speed') === '1' ? 1 : 4
    for (const line of recording.trim().split('\n')) {
      const { at, e } = JSON.parse(line)
      const delay = at / speed - (performance.now() - start)
      if (delay > 0) await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
        const timer = setTimeout(done, delay)
        signal.addEventListener('abort', done, { once: true })
      })
      if (signal.aborted) return
      // The recording predates the public link and short table headings.
      if (e.type === 'done') {
        e.report.id = 'quackathon'
        const topics: Record<string,string> = {
          q6:'Build time', q7:'Top prize', q9:'Second prize', q10:'Start time', q28:'Submit by', q30:'Prize pool'
        }
        for (const q of e.report.questions) q.topic ??= topics[q.id]
      }
      yield e
    }
    return
  }
  if (mock) {
    yield* (await import('./mock')).replay(input, signal)
    return
  }
  const response = await request('/api/' + ('id' in input ? 'recheck' : 'check'), input, signal, 'id' in input ? input.id : undefined)
  if (!response.body) throw new Error('No check data arrived. Try again.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let started: Report | undefined
  let ended = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += value || ''
      const lines = buffer.split('\n')
      buffer = done ? '' : lines.pop()!
      for (const line of lines) if (line.trim()) {
        const event: Progress & { key?: string } = JSON.parse(line)
        if (event.type === 'start') started = event.report
        if (event.type === 'done') reportKey(event.report.id, event.key)
        if (event.type === 'done' || event.type === 'error') ended = true
        yield event
      }
      if (done) break
    }
  } catch (error) {
    if (signal.aborted || !started || ended) throw error
  } finally {
    await reader.cancel().catch(() => {})
  }
  // The check keeps running on the server when the connection drops, so wait for the saved report.
  if (started && !ended && !signal.aborted) {
    yield { type: 'say', text: 'The connection dropped. Waiting for the finished report…' }
    const report = await finished(started, signal)
    if (report) yield { type: 'done', report }
  }
}

async function finished(started: Report, signal: AbortSignal): Promise<Report | undefined> {
  const until = Date.now() + 150_000
  while (Date.now() < until && !signal.aborted) {
    await new Promise(resolve => setTimeout(resolve, 3_000))
    try {
      const report = await getReport(started.id, signal)
      if (report.status === 'done' && report.checkedAt !== started.checkedAt) return report
    } catch { /* It is not saved yet, or the network is still away. */ }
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
