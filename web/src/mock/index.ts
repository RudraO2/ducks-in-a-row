import type { Check, Choices, Claim, Fix, Frequency, Progress, Question, Report, Row, Source } from '../api'

const date = '2026-12-30T08:30:00Z'
const changed = '2026-12-30T09:10:00Z'
const root = 'https://quackathon.example.org'
const pages: Source[] = [
  { id: 'event', title: 'Quackathon event page', url: root, kind: 'site', owner: 'organiser', status: 'read', readAt: date },
  { id: 'unstop', title: 'Unstop listing', url: 'https://unstop.com/hackathons/quackathon-example', kind: 'listing', owner: 'organiser', status: 'read', readAt: date },
  { id: 'slides', title: 'Kickoff slides', url: root + '/kickoff.pdf', kind: 'slides', owner: 'organiser', status: 'read', readAt: date },
  { id: 'video', title: 'Launch recording', url: root + '/recording', kind: 'video', owner: 'organiser', status: 'failed', reason: 'The recording is private. No transcript was available.' }
]
type Fact = [string, string, string, string, string, string?, string?]
const facts: Fact[] = [
  ['length', 'How long is the build?', '24 hours', 'The clock starts at kickoff. You have ', ' to build and submit your project.', '48 hours', 'slides'],
  ['close', 'When do submissions close?', '2 Jan, 6 pm IST', 'Upload your demo and code by ', '. Late entries will not be judged.', '2 Jan, 8 pm IST', 'unstop'],
  ['team', 'How big can a team be?', '4 people', 'You can enter solo or with up to ', ' on your team.'],
  ['cost', 'What does entry cost?', 'Free', 'Registration: ', '. Meals and snacks are included.'],
  ['place', 'Where is the event?', 'Bengaluru', 'Meet us in ', ' for the opening session.']
]

export function sample(id: string): Report {
  if (!['quackathon','agreed','single','joined','fixed-slides','fixed-unstop'].includes(id)) throw new Error('This sample is unavailable. Open an example from the home page.')
  const single = id === 'single'
  const sources = structuredClone(pages.slice(0, single ? 1 : id === 'agreed' ? 3 : 4))
  const claims: Claim[] = []
  const questions: Question[] = []
  const changes: Report['changes'] = []
  for (const [key, label, normal, before, after, alt, odd] of facts) {
    const rows: Row[] = []
    const corrected = id === 'joined' || id === 'fixed-' + odd
    if (corrected && alt && odd) {
      changes.push({ at: changed, sourceId: odd, questionId: key, label, from: alt, to: normal })
      sources.find(s => s.id === odd)!.readAt = changed
    }
    for (const source of sources.filter(s => s.status === 'read')) {
      const display = alt && source.id === odd && !corrected && id !== 'agreed' ? alt : normal
      const claim: Claim = {
        id: key + source.id, sourceId: source.id, quote: display, before, after,
        display, scope: [], value: { kind: 'text', text: display }
      }
      claims.push(claim)
      let row = rows.find(r => r.display === display)
      if (!row) rows.push(row = { display, value: claim.value, claimIds: [] })
      row.claimIds.push(claim.id)
    }
    rows.sort((a, b) => b.claimIds.length - a.claimIds.length)
    const split = rows.length > 1
    const pending = split && key === 'close'
    questions.push({
      id: key, label, rows, state: single ? 'single' : split ? 'disagree' : 'agree',
      confidence: pending || single ? 'unsettled' : split ? 'likely' : 'settled',
      pick: pending || single ? undefined : 0,
      reasons: split ? [pending ? 'The submission portal and event page give different times. Neither mentions an extension.' : 'The event page and Unstop agree. Only the kickoff slides say 48 hours.'] : [],
      safe: split ? pending ? 'Submit by 6 pm IST on 2 Jan. It’s the earlier cutoff.' : 'Plan for 24 hours so you have time to submit.' : undefined,
      ask: split ? pending ? 'Could you confirm whether submissions close at 6 pm or 8 pm IST on 2 Jan? The event page and Unstop differ.' : 'The event page and Unstop say 24 hours, but the kickoff slides say 48 hours. Could you confirm the build time?' : undefined
    })
  }
  const count = questions.filter(q => q.state === 'disagree').length
  const title = single ? 'Campus build night' : id === 'agreed' ? 'Open build weekend' : 'Quackathon'
  if (single || id === 'agreed') {
    sources[0].title = title + ' event page'
    sources.forEach(s => s.url = s.url.replace('quackathon', id))
  }
  return {
    version: 1, id, input: { url: sources[0].url }, status: 'done',
    subject: { title, about: 'A student hackathon in Bengaluru.' },
    headline: single ? 'Only one source to go on.' : count === 1 ? 'One answer still differs.' : count ? count + ' of 5 answers don’t match.' : 'All 5 answers agree.',
    createdAt: date, checkedAt: changes.length ? changed : date, sources, claims, questions, changes,
    stats: { ms: 24200, modelCalls: 0, inputTokens: 0, outputTokens: 0, usd: 0 },
    calls: [
      { id: '1', at: date, route: 'firecrawl:post:/scrape', why: 'Read the event page', status: 429, ms: 482, outcome: 'switched', note: 'Rate limit reached. Switched to direct reading.' },
      { id: '2', at: date, route: 'direct', why: 'Read the event page', status: 200, ms: 721, outcome: 'ok' },
      ...(!single ? [
        { id: '3', at: date, route: 'exa:post:/search', why: 'Find other public pages', status: 503, ms: 902, outcome: 'retried' as const, note: 'Service busy. Tried again after a short wait.' },
        { id: '4', at: date, route: 'exa:post:/search', why: 'Find other public pages', status: 200, ms: 1243, outcome: 'ok' as const },
        { id: '5', at: date, route: 'direct', why: 'Read Unstop listing', status: 200, ms: 1102, outcome: 'ok' as const },
        { id: '6', at: date, route: 'direct', why: 'Read kickoff slides', status: 200, ms: 2045, outcome: 'ok' as const }
      ] : []),
      ...(sources.length === 4 ? [{ id: '7', at: date, route: 'direct', why: 'Read launch recording', status: 403, ms: 394, outcome: 'skipped' as const, note: 'Private recording. Skipped this source.' }] : [])
    ],
    watch: JSON.parse(sessionStorage.getItem('watch-' + id) || 'null') || undefined
  }
}

export function schedule(report: Report, every: Frequency) {
  const watch = every === 'off' ? undefined : { every }
  sessionStorage.setItem('watch-' + report.id, JSON.stringify(watch || null))
  return { ...report, watch }
}

export function replacements(report: Report, choices: Choices) {
  const fixes: Fix[] = []
  for (const q of report.questions) {
    const chosen = q.rows[choices[q.id]]
    if (!chosen) continue
    for (const row of q.rows.filter(r => r !== chosen)) for (const claimId of row.claimIds) {
      const claim = report.claims.find(c => c.id === claimId)!
      fixes.push({ claimId, questionId: q.id, sourceId: claim.sourceId, from: claim.quote, to: chosen.display })
    }
  }
  return fixes
}

export async function* replay(input: Check, signal: AbortSignal): AsyncGenerator<Progress> {
  const again = 'id' in input
  let id = again ? input.id : input.url?.includes('single.example') ? 'single' : input.url?.includes('agreed.example') ? 'agreed' : 'quackathon'
  if (again && !['single', 'agreed', 'joined'].includes(id)) {
    if (!input.sourceId) id = 'joined'
    else if (['unstop', 'slides'].includes(input.sourceId)) {
      const fixed = 'fixed-' + input.sourceId
      id = id === 'quackathon' || id === fixed ? fixed : 'joined'
    }
  }
  const result = sample(id)
  if (again && input.id !== id) {
    const previous = sample(input.id)
    schedule(result, previous.watch?.every ?? 'off')
    result.watch = previous.watch
  }
  if (!again && input.unplug?.length) {
    result.calls = result.calls.filter(c => !input.unplug?.includes(c.route.split(':')[0]))
  }
  const delay = (ms: number) => new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, again ? ms / 4 : ms)
    signal.addEventListener('abort', done, { once: true })
  })
  yield { type: 'start', report: { ...result, calls: [], claims: [], questions: [], sources: [], changes: [], headline: '', status: 'running' } }
  yield { type: 'say', text: again ? 'Looking for changes on the page…' : 'Reading the event details…' }
  const queue = result.sources.filter(s => !again || !input.sourceId || s.id === input.sourceId)
  for (const [index, source] of queue.entries()) {
    if (signal.aborted) return
    yield { type: 'source', source: { ...source, status: 'reading', reason: undefined, readAt: undefined } }
    await delay(1250)
    if (index === 0) yield { type: 'say', text: again ? 'Checking the updated wording…' : 'Looking for other public pages…' }
    await delay(1300)
    yield { type: 'source', source }
    yield { type: 'claims', claims: result.claims.filter(c => c.sourceId === source.id), sourceId: source.id }
  }
  yield { type: 'say', text: 'Comparing dates, rules and costs…' }
  for (const question of result.questions) {
    if (signal.aborted) return
    await delay(1450)
    yield { type: 'question', question }
  }
  yield { type: 'say', text: 'Matching each answer to its source…' }
  await delay(2600)
  yield { type: 'done', report: result }
}
