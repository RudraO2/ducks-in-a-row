import { useEffect, useRef, useState } from 'preact/hooks'
import { Duck, Icon, Scenery } from './art'
import { endpoint, fixes, mock, safeUrl, sessionKey, watch } from './api'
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
  return <button class={'secondary' + (status === 'Copied' ? ' copied' : '')} onClick={async () => {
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
      <Duck kind={source.kind} visitor={source.owner === 'third-party'}/>
      <h2 id="page-title">{source.title}</h2>
      <p class="muted">{statusText[source.status]}{source.readAt && ' · ' + time(source.readAt)}</p>
      {source.reason && <p>{source.reason}</p>}
      {href && <a class="inline" target="_blank" rel="noopener noreferrer" href={href}>Open page <Icon name="external" size={16}/></a>}
      {!matches.length && !extra.length && source.status !== 'failed' && <p>{report.status === 'running' ? 'Quotes will appear here as they come in.' : 'No matching quotes on this page.'}</p>}
      {[...matches, ...extra].map(({ c, label }) => <section key={c.id}>
        <h3>{label}</h3><blockquote><mark>{c.quote}</mark></blockquote>
        {(c.before || c.after) && <details><summary>See it in context <Icon name="down" size={16}/></summary>
          <blockquote>{c.before}<mark>{c.quote}</mark>{c.after}</blockquote>
        </details>}
        {c.scope.length > 0 && <small>Applies to {c.scope.join(', ')}</small>}
      </section>)}
    </div>
  </dialog>
}

function sourceName(s: Source) {
  if (s.url.includes('hack.produck.dev/quack')) return 'Event page'
  if (s.kind === 'slides' && /48-HOUR BUILD/i.test(s.title)) return 'Kickoff slides'
  return s.title
}

export function Sources({ report, inspect, working = false }: View & { working?: boolean }) {
  const [gone, remove] = useState<string[]>([])
  const leaving = report.sources.filter(s => s.status === 'unused' && !gone.includes(s.id)).map(s => s.id)
  useEffect(() => {
    if (!leaving.length) return
    const timer = setTimeout(() => remove(ids => [...ids, ...leaving]), 1450)
    return () => clearTimeout(timer)
  }, [leaving.join(',')])
  return <div class={'sources' + (working ? ' swimming' : '')}>
    {report.sources.filter(s => !gone.includes(s.id)).map(s => <button key={s.id} class={'bird ' + s.status} title={s.title} aria-label={s.title + ', ' + statusText[s.status]} disabled={s.status === 'unused'} onClick={() => inspect(s)}>
      <span class="float"><Duck kind={s.kind} visitor={s.owner === 'third-party'}/></span><span>{working ? sourceName(s).replace(/^Discord announcement$/, 'Discord') : s.title}{s.reason && !working && <small>{s.reason}</small>}</span>
      <span class="status">{s.status === 'read' && <Icon name="check" size={16}/>}{statusText[s.status]}</span>
    </button>)}
  </div>
}
export function members(report: Report, rows: Row[]) {
  const claims = new Set(rows.flatMap(r => r.claimIds))
  const ids = new Set(report.claims.filter(c => claims.has(c.id)).map(c => c.sourceId))
  return report.sources.filter(s => ids.has(s.id) && s.status !== 'unused')
}

function Queue({ report, inspect, q, rows, small }: View & { q: Question; rows: Row[]; small?: boolean }) {
  const list = members(report, rows)
  return <div class={'queue' + (small ? ' small' : '')} role="group" aria-label={rows.map(r => r.display + ': ' + members(report, [r]).map(sourceName).join(', ')).join('. ')}>
    {list.map(s => <button key={s.id} title={s.title} aria-label={'Read ' + sourceName(s) + ' on ' + q.label}
      onClick={() => inspect(s, q)}>
      <Duck kind={s.kind} visitor={s.owner === 'third-party'}/>{!small && <span>{sourceName(s)}{s.status === 'cached' && ' (cached)'}</span>}
    </button>)}
  </div>
}

const topics: [RegExp, string][] = [
  [/^when do submissions close/i, 'Submit by'], [/^how long is the build/i, 'Build time'],
  [/itself start, at kickoff/i, 'Kickoff'], [/^what does first place win/i, 'First place'],
  [/^what does second place win/i, 'Second place'], [/^is there a cash prize pool total/i, 'Prize pool']
]
const topic = (q: Question) => topics.find(([pattern]) => pattern.test(q.label))?.[1] || q.label
const order = (q: Question) => topic(q) === 'Submit by' ? 0 : topic(q) === 'Build time' ? 1 : topic(q) === 'Kickoff' ? 2 : 3
const chosen = (q: Question) => q.confidence === 'unsettled' || q.pick == null ? undefined : q.rows[q.pick]
const brief = (s: string) => s.replace(/:00 (?=[ap]m)/gi, ' ')
function Mark({q}: {q:Question}) {
  const state = chosen(q) ? q.confidence : 'unsettled'
  return <span class={'mark ' + state}>{state === 'unsettled' ? <b>?</b> : <Icon name={state === 'likely' ? 'crown' : 'check'} size={17}/>}{state}</span>
}

function Flock({list, other = [], arrival}: {list:Source[]; other?:Source[]; arrival?:string}) {
  const returning = list.find(s => s.id === arrival)
  return <span class="flock" aria-hidden="true">
    {list.filter(s => s.id !== arrival).map(s => <Duck key={s.id} kind={s.kind} visitor={s.owner === 'third-party'}/>)}
    {returning && <span class="arrival"><Duck kind={returning.kind} visitor={returning.owner === 'third-party'}/></span>}
    {other.length > 0 && <span class="drifted">{other.map(s => <Duck key={s.id} kind={s.kind} visitor={s.owner === 'third-party'}/>)}</span>}
  </span>
}

function Summary({report, issues, joined}: {report:Report; issues:Question[]; joined:Record<string,string>}) {
  const pages = report.sources.filter(s => ['read','cached'].includes(s.status))
  const changed = report.questions.filter(q => joined[q.id])
  const outside = new Set(issues.flatMap(q => {
    const pick = chosen(q)
    return pick ? members(report, q.rows.filter(r => r !== pick)) : []
  }))
  const solo = pages.length === 1
  const matched = report.questions.some(q => q.state === 'agree')
  const unclear = report.questions.some(q => q.state === 'unclear')
  return <section class={'overview' + (issues.length ? '' : ' still')}>
    <Scenery/>
    {changed.length > 0 && <div class="reunion" role="status">
      <h2>{issues.length || unclear ? 'Back in a row' : 'All in a row'}</h2>
      {changed.map(q => <p key={q.id}>{topic(q)} · <b>{q.rows[0]?.display}</b></p>)}
      <Flock list={issues.length ? members(report,changed.flatMap(q => q.rows)) : pages} arrival={joined[changed[0].id]}/>
    </div>}
    {issues.length ? <>
      <div class="pondTitle"><h2>What to go with</h2><span>{issues.length} {issues.length === 1 ? 'answer differs' : 'answers differ'}</span></div>
      {issues.map(q => {
        const pick = chosen(q)
        const alternatives = members(report, q.rows.filter(r => r !== (pick || q.rows[0])))
        const list = members(report, [pick || q.rows[0]].filter(Boolean)).filter(s => !alternatives.includes(s))
        const other = alternatives
        const answer = pick ? brief(pick.display) : q.rows.map(r => brief(r.display)).join(' or ')
        return <a key={q.id} class="summaryLine" href={'#question-' + encodeURIComponent(q.id)}>
          <span class="topic">{topic(q)}</span><strong>{answer}</strong><Mark q={q}/>
          <Flock list={list} other={other}/><Icon name="down" size={20}/>
        </a>
      })}
      {outside.size > 0 && <div class="outliers"><b>{outside.size === 1 ? 'Check this page' : 'Pages to check'}</b> {Array.from(outside).map(s => <span key={s.id}><Duck kind={s.kind} visitor={s.owner === 'third-party'}/>{sourceName(s)}</span>)}</div>}
    </> : !changed.length && <>
      <h2>{solo ? 'One duck so far' : unclear ? 'Some answers are unclear' : matched ? 'All in a row' : 'No matching answers yet'}</h2>
      <Flock list={pages}/>
      <p>{solo ? 'Paste the announcement too so we can compare the two.' : unclear ? 'Check which rules apply to you below.' : matched ? 'The pages agree on the answers below.' : 'Try another link or add the announcement.'}</p>
    </>}
  </section>
}

function Pond({ report, inspect, q }: View & { q: Question }) {
  const pick = chosen(q)
  const reason = (s: string) => report.sources.reduce((line, page) => page.title ? line.replaceAll(page.title, sourceName(page)) : line, s)
    .replace(/^Kickoff slides was /, 'The kickoff slides were ').replace(/^Event page is /, 'The event page is ')
  return <article class="pond" id={'question-' + q.id} tabIndex={-1}>
    <div class="questionTitle"><h3>{q.label}</h3><Mark q={q}/></div>
    <div class="comparison">
      <div class="lanes">
        {q.rows.map((row, i) => <div class={'lane' + (pick === row ? ' picked' : '')} key={i}>
          <div class="value">{pick === row && <strong><Icon name="crown" size={18}/>Go with</strong>}{brief(row.display)}</div>
          <Queue {...{report, inspect, q}} rows={[row]}/>
        </div>)}
      </div>
      <div class="advice">
        {q.safe && <div class="safe"><b>Until it’s settled</b> {q.safe}</div>}
        {q.reasons[0] && <p>{reason(q.reasons[0])}</p>}
        {q.state === 'unclear' && <p>These answers may cover different things.</p>}
        {q.reasons.length > 1 && <details><summary>Why <Icon name="down" size={17}/></summary>
          {q.reasons.slice(1).map((r,i) => <p key={i}>{reason(r)}</p>)}</details>}
        {q.ask && <details class="ask"><summary>Ask the organiser <Icon name="down" size={17}/></summary>
          <p>{q.ask}</p><Copy label="Copy message" value={q.ask}/>
        </details>}
      </div>
    </div>
  </article>
}

function Answer({report, inspect, q}: View & {q:Question}) {
  const [open, toggle] = useState(false)
  return <div class="answer">
    <div class="answerMain">
      <button aria-expanded={open} onClick={() => toggle(!open)}><span>{q.label}</span><b>{q.rows[0]?.display}</b><Icon name="down" size={18}/></button>
      <Queue small {...{report, inspect, q}} rows={q.rows}/>
    </div>
    {open && <div class="wordings">{q.rows.map((r,i) => <div key={i}>
      <b>{r.display}</b>{members(report,[r]).map(s => <button key={s.id} class="link" onClick={() => inspect(s,q)}>{sourceName(s)}</button>)}
    </div>)}</div>}
  </div>
}

export function LiveRows({report, inspect}:View) {
  const latest = report.questions.slice().reverse()
  const known = new Set(latest.flatMap(q => q.rows.flatMap(r => r.claimIds)))
  const pending = report.claims.filter(c => !known.has(c.id)).slice(-3)
  return <section class="forming">
    <h2 aria-live="polite">{latest.length ? latest.length + (latest.length === 1 ? ' question' : ' questions') + ' so far' : 'First answers'}</h2>
    {pending.map(c => <div class="partial" key={c.id}><Duck kind={report.sources.find(s => s.id === c.sourceId)?.kind}/>{c.display}</div>)}
    {latest.map(q => <div class="liveRow" key={q.id}><h3>{q.label}</h3>
      {q.rows.map((r,i) => <div key={i}>{r.display}<Queue small {...{report,inspect,q}} rows={[r]}/></div>)}
    </div>)}
  </section>
}

function Practice({report, run, issues}: Action & {issues: Question[]}) {
  const pages = report.sources.filter(s => safeUrl(s.url) && new URL(s.url).pathname.startsWith('/practice/'))
  if (!pages.length || !issues.length) return null
  const wrong = new Set(issues.flatMap(q => members(report, q.rows.filter(row => row !== chosen(q)))).filter(s => pages.includes(s)))
  return <section class="practice"><h2>Bring the ducks together</h2>
    <ol><li>Open a page that differs. {Array.from(wrong.size ? wrong : pages).map(s => <a key={s.id} class="inline" href={s.url} target="_blank" rel="noopener noreferrer">{s.title} <Icon name="external" size={16}/></a>)}</li>
    <li>Choose the matching answer on that page.</li>
    <li>Come back here and <button class="link" onClick={() => run({id:report.id})}>Check again <Icon name="retry" size={17}/></button></li></ol>
  </section>
}

export function Findings({ report, inspect, joined, unused, run }: View & Action & { joined: Record<string,string>; unused: Source[] }) {
  const group = (state: Question['state']) => report.questions.filter(q => q.state === state)
  const issues = group('disagree').sort((a,b) => order(a)-order(b))
  const agreed = group('agree')
  const single = group('single')
  return <>
    <Summary {...{report,issues,joined}}/>
    <Practice {...{report,run,issues}}/>
    {(issues.length > 0 || group('unclear').length > 0) && <div class="sectionTitle"><h2>Where pages differ</h2><span>Pick a duck to see the exact words.</span></div>}
    {[...issues,...group('unclear')].map(q => <Pond key={q.id} {...{ report, inspect, q }}/>)}
    {agreed.length > 0 && <section class="agreements">
      <div class="sectionTitle"><h2>All in a row <span>({agreed.length})</span></h2><span>Open a question to compare the wording.</span></div>
      {agreed.map(q => <Answer key={q.id} {...{report, inspect, q}}/>)}
    </section>}
    {single.length > 0 && <details class="fold"><summary>Only one page says this ({single.length}) <Icon name="down"/></summary>
      {single.map(q => <Answer key={q.id} {...{report, inspect, q}}/>)}
    </details>}
    <details class="fold"><summary>Sources checked ({report.sources.length}) <Icon name="down"/></summary><Sources report={report} inspect={inspect}/></details>
    {unused.length > 0 && <details class="fold unused">
      <summary>Sources left out ({unused.length}) <Icon name="down"/></summary>
      {unused.map(s => <div key={s.id}>{safeUrl(s.url) ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> : <b>{s.title}</b>}
        {s.reason && <small>{s.reason}</small>}</div>)}
    </details>}
  </>
}

type Action = { report: Report; run: (body: Check) => void }
export function Organiser({ report, run }: Action) {
  const issues = report.questions.filter(q => q.state === 'disagree').sort((a,b) => order(a)-order(b))
  const [choices, choose] = useState<Choices>(() => Object.fromEntries(issues.filter(q => chosen(q)).map(q => [q.id, q.pick!])))
  const [list, setList] = useState<Fix[]>([])
  const [pageId, openPage] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!Object.keys(choices).length) return
    const abort = new AbortController()
    setBusy(true)
    setError('')
    fixes(report, choices, abort.signal).then(value => {
      if (!abort.signal.aborted) setList(value)
    }).catch(e => {
      if (!abort.signal.aborted) setError(e.message)
    }).finally(() => { if (!abort.signal.aborted) setBusy(false) })
    return () => abort.abort()
  }, [choices,report])
  const pages = report.sources.filter(s => list.some(f => f.sourceId === s.id))
  const selected = pages.find(s => s.id === pageId) || pages[0]
  if (!issues.length) return <h2>No conflicting answers to fix</h2>
  return <section class="owner">
    <div class="choices"><h2>Pick the right answers</h2>
      <p>Start with the suggested answers. Choose any that are still open.</p>
      {issues.map(q => <label key={q.id}>{topic(q)}
        <select value={choices[q.id] ?? ''} onChange={e => {
          const next = {...choices}
          if (e.currentTarget.value === '') delete next[q.id]
          else next[q.id] = Number(e.currentTarget.value)
          setList([]); setError(''); setBusy(false); choose(next)
        }}>
          <option value="">Leave open</option>
          {q.rows.map((r,i) => <option value={i} key={i}>{r.display}</option>)}
        </select>
      </label>)}
    </div>
    <div class="edits">
      <h2>Edits by page</h2>
      <p>Find the words on the left. Copy the replacement on the right.</p>
      {busy && <p role="status">Preparing edits…</p>}
      {!error && !busy && !list.length && <p>No edits for these choices.</p>}
      {error && <p role="alert">{error} <button class="link" onClick={() => choose({...choices})}>Try again</button></p>}
      <div class="pagePicker">{pages.map(s => <button key={s.id} aria-pressed={s === selected} onClick={() => openPage(s.id)}>
        <Duck kind={s.kind} visitor={s.owner === 'third-party'}/>{sourceName(s)} ({list.filter(f => f.sourceId === s.id).length})
      </button>)}</div>
      {pages.filter(s => s === selected).map(s => {
        const changes = list.filter(f => f.sourceId === s.id)
        const url = safeUrl(s.url)
        return changes.length > 0 && <section key={s.id} class="pageEdits">
          <div><h3>{url ? <a class="inline" href={url} target="_blank" rel="noopener noreferrer">{sourceName(s)} <Icon name="external" size={17}/></a> : s.title}</h3>
            <button class="link" onClick={() => run({ id:report.id,sourceId:s.id })}><Icon name="retry" size={17}/>Check this page again</button></div>
          {new Set(changes.map(f => f.from)).size < changes.length && <p class="overlap">Some edits share a line. Combine those changes before you paste.</p>}
          {changes.map(f => <div key={f.claimId} class="edit">
            <del>{f.from}</del><Icon name="arrow" size={17}/><ins>{f.to}</ins><Copy value={f.to}/>
          </div>)}
        </section>
      })}
    </div>
  </section>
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

export function KeyField() {
  const [key, set] = useState(sessionKey())
  return <div class="keyField"><label>Use your own Produck key
    <input type="password" autoComplete="off" spellcheck={false} value={key} placeholder="Paste your key" onInput={e => set(sessionKey(e.currentTarget.value.trim()))}/>
  </label><small>Sent with your check, never stored on our side.</small></div>
}

function service(route: string) {
  const name = route.split(':')[0]
  return name === 'direct' ? 'Direct read' : name.charAt(0).toUpperCase() + name.slice(1)
}

export function Log({ report, run }: Action) {
  const providers = Array.from(new Set(['firecrawl','tavily','exa', ...report.calls.filter(c => c.route.includes(':') && !c.route.startsWith('produck:')).map(c => c.route.split(':')[0])]))
  return <section class="log">
    <div class="logHead">
      <div><h2>What we asked Produck for</h2>
        <div class="totals"><b>{(report.stats.ms/1000).toFixed(1)} s</b><b>{report.calls.length} service calls</b><b>{report.stats.modelCalls} model calls</b><b>${report.stats.usd.toFixed(4)}</b></div>
      </div><KeyField/>
    </div>
    <div class="unplug">
      <div class="tug" aria-hidden="true"><Duck/><svg viewBox="0 0 80 50" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round">
        <path d="M82 14Q62 47 42 29M21 21L8 17M19 31L6 27"/><path d="M24 12L42 18Q54 42 33 44L15 39Z" fill="#ffcd49"/>
      </svg></div>
      <div><h3>Pull the plug</h3><p>Run the same check with one service switched off.</p></div>
      <div class="actions">{providers.map(name => <button class="secondary" key={name} onClick={() => run({ ...report.input, unplug: [name] })}>Unplug {service(name)}</button>)}</div>
    </div>
    {!report.calls.length && <p>No calls recorded.</p>}
    {report.calls.map((call,i) => {
      const next = report.calls.slice(i+1).find(c => c.why === call.why && service(c.route) !== service(call.route))
      const moved = call.outcome === 'switched' && next
      const message = call.status === 402 || /out of credits|insufficient credits/i.test(call.note || '') ? 'Out of credits' : call.status === 429 ? 'Rate limit reached' : 'Service unavailable'
      return <div class="call" key={call.id}>
        <b title={call.route}>{service(call.route)}</b>
        <div>{call.why}
          {moved ? <small class="warning">{message}, moved to {service(next.route)}.</small> : call.note && <small>{call.note}</small>}
        </div>
        <span title={time(call.at)}>{call.ms} ms</span>
        <strong class={call.outcome === 'ok' ? 'success' : 'warning'}>{call.status} · {call.outcome}</strong>
      </div>
    })}
  </section>
}
