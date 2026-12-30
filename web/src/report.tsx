import { useEffect, useRef, useState } from 'preact/hooks'
import { Duck, Icon } from './art'
import { endpoint, fixes, mock, safeUrl, watch } from './api'
import type { Check, Choices, Fix, Frequency, Question, Report, Row, Source } from './api'

export function time(value?: string) {
  if (!value || isNaN(Date.parse(value))) return value
  return new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
}

export function Copy({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(''), 3300)
    return () => clearTimeout(timer)
  }, [status])
  return <button class="secondary" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setStatus('Copied') }
    catch { setStatus('Select the text and copy manually') }
  }}><Icon name={status === 'Copied' ? 'check' : 'copy'} size={17}/><span aria-live="polite">{status || label}</span></button>
}

export type Inspect = (source: Source, question?: Question) => void
type View = { report: Report; inspect: Inspect }
const statusText = { reading: 'Reading', read: 'Read', failed: 'Couldn’t read', cached: 'Cached copy', unused: 'Not used' }
export function Evidence({ report, source, question, close }: { report: Report; source: Source; question?: Question; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const href = safeUrl(source.url)
  const claims = report.claims.filter(c => c.sourceId === source.id)
  const groups = report.questions.filter(q => !question || question.id === q.id)
  const matches = groups.flatMap(q => claims.filter(c => q.rows.some(r => r.claimIds.includes(c.id))).map(c => ({ c, label: q.label })))
  const extra = question ? [] : claims.filter(c => !matches.some(m => m.c.id === c.id)).map(c => ({ c, label: c.display }))
  return <dialog ref={dialog} aria-labelledby="page-title" onCancel={close} onClick={e => { if (e.target === dialog.current) close() }}>
    <div class="evidence">
      <button class="icon close" aria-label="Close source" onClick={close}><Icon name="close"/></button>
      <Duck kind={source.kind}/>
      <h2 id="page-title">{source.title}</h2>
      <p class="muted">{statusText[source.status]}{source.readAt && ' · ' + time(source.readAt)}</p>
      {source.reason && <p>{source.reason}</p>}
      {href && <a class="inline" target="_blank" rel="noopener noreferrer" href={href}>Open page <Icon name="external" size={16}/></a>}
      {!matches.length && !extra.length && source.status !== 'failed' && <p>{report.status === 'running' ? 'Quotes will appear here as they come in.' : 'No matching quotes on this page.'}</p>}
      {[...matches, ...extra].map(({ c, label }) => <section key={c.id}>
        <h3>{label}</h3><blockquote>{c.before}<mark>{c.quote}</mark>{c.after}</blockquote>
        {c.scope.length > 0 && <small>Applies to {c.scope.join(', ')}</small>}
      </section>)}
    </div>
  </dialog>
}

export function Sources({ report, inspect, working = false }: View & { working?: boolean }) {
  return <div class={'sources' + (working ? ' swimming' : '')}>
    {report.sources.map(s => <button key={s.id} onClick={() => inspect(s)}>
      <Duck kind={s.kind}/><span>{s.title}{s.reason && <small>{s.reason}</small>}</span>
      <span class={'status ' + s.status}>{s.status === 'read' && <Icon name="check" size={16}/>}{statusText[s.status]}</span>
    </button>)}
  </div>
}
function members(report: Report, row: Row) {
  const ids = new Set(report.claims.filter(c => row.claimIds.includes(c.id)).map(c => c.sourceId))
  return report.sources.filter(s => ids.has(s.id))
}

function Queue({ report, inspect, q, row, compact, joined }: View & { q: Question; row: Row; compact?: boolean; joined?: string }) {
  const list = members(report, row)
  if (joined) list.sort((a,b) => Number(a.id === joined) - Number(b.id === joined))
  return <div class={'queue' + (compact ? ' small' : '')} role="group" aria-label={row.display + ' according to ' + list.length + (list.length === 1 ? ' source' : ' sources')}>
    {list.map(s => <button key={s.id} title={s.title} aria-label={'Read ' + s.title + ' on ' + q.label + ' ' + row.display}
      onClick={() => inspect(s, q)} class={s.id === joined ? 'arrival' : ''}>
      <Duck kind={s.kind}/>{!compact && <span>{s.title}{s.status === 'cached' && ' (cached)'}</span>}
    </button>)}
  </div>
}

function Pond({ report, inspect, q, joined }: View & { q: Question; joined?: string }) {
  const pick = q.confidence !== 'unsettled' && q.pick !== undefined ? q.rows[q.pick] : undefined
  const lanes = useRef<HTMLDivElement>(null)
  const [waiting, setWaiting] = useState(Boolean(joined))
  useEffect(() => {
    if (!joined) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        setWaiting(false)
        observer.disconnect()
      }
    }, { threshold: .35 })
    observer.observe(lanes.current!)
    return () => observer.disconnect()
  }, [joined])
  return <article class="sheet pond">
    <h2>{q.label}</h2>
    <div ref={lanes} class={'lanes' + (joined ? ' reunion' : '') + (waiting ? ' waiting' : '')}>
      {q.rows.map((row, i) => <div class="lane" key={i}>
        <div class="value">
          {!joined && pick === row && <strong><Icon name="crown" size={19}/>{q.confidence === 'likely' ? 'Likely' : 'Confirmed'}</strong>}
          {row.display}
        </div>
        <Queue {...{ report, inspect, row, q, joined }}/>
      </div>)}
    </div>
    {joined ? <p class="success">The sources now agree on {q.rows[0].display}.</p> : <div class="advice">
      <div>
        <h3>{q.state === 'unclear' ? 'These may cover different cases' : pick ? (q.confidence === 'likely' ? 'Likely ' : 'Go with ') + pick.display : 'Still unsettled'}</h3>
        {q.reasons.map((reason,i) => <p key={i}>{reason}</p>)}
      </div>
      {q.safe && <div><h3>Until it’s settled</h3><p>{q.safe}</p></div>}
    </div>}
    {q.ask && <details class="ask"><summary>Ask the organiser <Icon name="down" size={17}/></summary>
      <p>{q.ask}</p><Copy label="Copy message" value={q.ask}/>
    </details>}
  </article>
}

export function Findings({ report, inspect, joined, unused }: View & { joined: Record<string,string>; unused: Source[] }) {
  const group = (state: Question['state']) => report.questions.filter(q => q.state === state)
  const issues = [...group('disagree'), ...group('unclear')]
  const agreed = group('agree').filter(q => !joined[q.id])
  const single = group('single')
  return <>
    {report.questions.length === 0 && <div class="sheet"><h2>No answers to compare</h2><p>Try a direct link to the rules or paste the announcement.</p></div>}
    {issues.length > 0 && <p class="hint">Select a duck to see the exact quote.</p>}
    {issues.map(q => <Pond key={q.id} {...{ report, inspect, q }}/>)}
    {group('agree').filter(q => joined[q.id]).map(q => <Pond key={q.id} {...{ report, inspect, q }} joined={joined[q.id]}/>)}
    {agreed.length > 0 && <section class="sheet agreements">
      <h2>{issues.length ? 'Where sources agree' : 'Ducks in a row'}</h2>
      {agreed.map(q => q.rows.map((row,i) => <div class="agreement" key={q.id+i}>
        <h3>{q.label}</h3><b>{row.display}</b><Queue compact {...{ report, inspect, row, q }}/>
      </div>))}
    </section>}
    {single.length > 0 && <section class="sheet"><h2>One source only</h2>
      <p>There’s no second source to compare these answers with.</p>
      {single.map(q => q.rows.map((row,i) => <div class="single" key={q.id+i}>
        <h3>{q.label}</h3><b>{row.display}</b>
        {members(report, row).map(s => <button key={s.id} class="link" aria-label={'View quote from ' + s.title + ' on ' + q.label} onClick={() => inspect(s,q)}>View quote</button>)}
      </div>))}
    </section>}
    {report.sources.length > 0 && <section class="sheet"><h2>Sources checked</h2><Sources report={report} inspect={inspect}/></section>}
    {unused.length > 0 && <section class="sheet unused">
      <h2>Sources not used</h2>
      <ul>{unused.map(s => {
        const href = safeUrl(s.url)
        return <li key={s.id}>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{s.title}</a> : <b>{s.title}</b>}
          {s.reason && <small>{s.reason}</small>}</li>
      })}</ul>
    </section>}
  </>
}

type Action = { report: Report; run: (body: Check) => void }
export function Organiser({ report, run }: Action) {
  const issues = report.questions.filter(q => q.state === 'disagree')
  const [choices, choose] = useState<Choices>({})
  const [list, setList] = useState<Fix[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = issues.length > 0 && issues.every(q => Number.isInteger(choices[q.id]))
  useEffect(() => {
    if (!ready) return
    const abort = new AbortController()
    setBusy(true)
    setError('')
    fixes(report, choices, abort.signal).then(value => {
      if (!abort.signal.aborted) setList(value)
    }).catch(e => {
      if (!abort.signal.aborted) setError(e.message)
    }).finally(() => { if (!abort.signal.aborted) setBusy(false) })
    return () => abort.abort()
  }, [choices])
  const again = (sourceId?: string) => run({ id: report.id, sourceId })
  return <>
    <section class="sheet">
      <h2>{issues.length ? 'Which answers are correct?' : 'No conflicting answers to fix'}</h2>
      {issues.length > 0 && <p>Choose one answer for each question to get suggested edits.</p>}
      {issues.map(q => <fieldset key={q.id}><legend>{q.label}</legend>
        <div class="options">{q.rows.map((row,i) => <label key={i}><input type="radio" name={q.id} checked={choices[q.id] === i}
          onChange={() => { setList([]); choose({ ...choices, [q.id]: i }) }}/>{row.display}</label>)}</div>
      </fieldset>)}
      {busy && <p role="status">Preparing edits…</p>}
      {error && <p role="alert">{error} <button class="link" onClick={() => choose({...choices})}>Try again</button></p>}
    </section>
    {list.length > 0 && <h2>Edits by page</h2>}
    {report.sources.map(s => {
      const changes = list.filter(f => f.sourceId === s.id)
      return changes.length > 0 && <section key={s.id} class="sheet">
        <h3>{s.title}</h3>
        {changes.map(f => <div key={f.claimId} class="change">
          <div>Replace <del>{f.from}</del> with <ins>{f.to}</ins></div><Copy value={f.to} label="Copy replacement"/>
        </div>)}
        <button class="link" onClick={() => again(s.id)}><Icon name="retry" size={17}/>Check this page again</button>
      </section>
    })}
    <section class="sheet">
      <h2>Check for updates</h2>
      <p>After editing the original pages, check them again to see what changed.</p>
      {mock && <p class="muted">The sample recheck shows the slides changing to 24 hours and the listing changing to 6 pm.</p>}
      <div class="actions"><button class="primary" onClick={() => again()}><Icon name="retry"/>Check all again</button>
        <details><summary>Check one page <Icon name="down" size={16}/></summary>
          {report.sources.map(s => <button key={s.id} class="link pageLink" onClick={() => again(s.id)}>{s.title}</button>)}
        </details></div>
    </section>
  </>
}

export function Watch({ report, save }: { report: Report; save: (r: Report) => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const calendar = endpoint('calendar', report.id)
  const feed = endpoint('feed', report.id)
  async function change(every: Frequency) {
    setBusy(true)
    setMessage('')
    try { save(await watch(report, every)); setMessage(mock ? 'Sample preference saved for this session.' : 'Schedule saved.') }
    catch (e) { setMessage((e as Error).message + ' Try selecting the schedule again.') }
    finally { setBusy(false) }
  }
  return <>
    <section class="sheet">
      <h2>Keep watch</h2>
      <p>{mock ? 'Sample only. Live reports can schedule checks and publish feeds.' : 'Check for changes automatically and keep your calendar up to date.'}</p>
      <fieldset disabled={busy}><legend>Check these sources</legend>
        <div class="options">{(['hour','day','off'] as const).map((v,i) => <label key={v}>
          <input type="radio" name="frequency" checked={(report.watch?.every || 'off') === v} onChange={() => change(v)}/>{['Hourly','Daily','Off'][i]}</label>)}</div>
      </fieldset>
      <div role="status">{busy ? 'Saving…' : message}</div>
      {report.watch?.nextAt && <p>Next check {time(report.watch.nextAt)}</p>}
      {report.watch?.until && <p>Watching until {time(report.watch.until)}</p>}
      <div class="change"><div><h3>Calendar</h3><small>{calendar}</small></div>
        <div class="actions">{!mock && <a class="inline" href={calendar.replace(/^https?/, 'webcal')} rel="noopener noreferrer"><Icon name="calendar" size={18}/>Subscribe</a>}
          <Copy label="Copy link" value={calendar}/></div>
      </div>
      <div class="change"><div><h3>Change feed</h3><small>{feed}</small></div>
        <div class="actions">{!mock && <a class="inline" href={feed} target="_blank" rel="noopener noreferrer">Open feed <Icon name="external" size={16}/></a>}<Copy label="Copy link" value={feed}/></div>
      </div>
    </section>
    <section class="sheet"><h2>What changed</h2>
      {!report.changes.length && <p>No changes recorded yet.</p>}
      {report.changes.slice().reverse().map((item,i) => <div class="change" key={i}>
        <div><h3>{item.label}</h3><small>{report.sources.find(s => s.id === item.sourceId)?.title} · {time(item.at)}</small></div>
        <div><del>{item.from}</del> to <ins>{item.to}</ins></div></div>)}
    </section>
  </>
}

export function Log({ report, run }: Action) {
  const providers = Array.from(new Set(['firecrawl','exa', ...report.calls.filter(c => c.route.includes(':')).map(c => c.route.split(':')[0])]))
  const [off, setOff] = useState(providers[0])
  return <>
    <section class="sheet">
      <h2>How this was checked</h2>
      <p>Switch off one service for a new run to see how the check handles a failure.</p>
      <div class="actions"><label class="select">Switch off <select value={off} onChange={e => setOff(e.currentTarget.value)}>
        {providers.map(name => <option value={name} key={name}>{name}</option>)}</select></label>
        <button class="primary" onClick={() => run({ ...report.input, unplug: [off] })}>Run again <Icon name="arrow"/></button></div>
    </section>
    <section class="sheet"><h2>Service calls</h2>
      {!report.calls.length && <p>No calls recorded.</p>}
      {report.calls.map(call => <div class="call" key={call.id}>
        <div><h3>{call.why}</h3><small>{call.route} · {time(call.at)} · {call.ms} ms</small></div>
        <strong class={call.outcome === 'ok' ? 'success' : 'warning'}>{call.status} · {call.outcome}</strong>
        {call.note && <p>{call.note}</p>}
      </div>)}
    </section>
  </>
}
