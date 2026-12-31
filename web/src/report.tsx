import { useEffect, useRef, useState } from 'preact/hooks'
import { Boat, Icon, Scenery } from './art'
import { endpoint, fixes, mock, safeUrl, sessionKey, watch } from './api'
import { reply } from '../../src/shared/reply'
import type { Call, Check, Choices, Fix, Frequency, Question, Report, Row, Source } from './api'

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
const statusText = { reading: 'Reading', read: 'Read', failed: 'Couldn’t read', cached: 'Older copy', unused: 'Not used' }
function useModal() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    const trigger = document.activeElement
    el.showModal()
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll<HTMLElement>('button:enabled,a[href],summary,iframe')].filter(item => item.getClientRects().length)
      const end = e.shiftKey ? items[0] : items.at(-1)
      if (document.activeElement === end) {
        e.preventDefault()
        const target = e.shiftKey ? items.at(-1) : items[0]
        target?.focus()
      }
    }
    el.addEventListener('keydown', trap)
    return () => {
      el.removeEventListener('keydown', trap)
      el.close()
      if (trigger instanceof HTMLElement) trigger.focus({preventScroll:true})
    }
  }, [])
  return dialog
}
export function Evidence({ report, source, question, close }: { report: Report; source: Source; question?: Question; close: () => void }) {
  const dialog = useModal()
  const href = safeUrl(source.url)
  const [editing, edit] = useState(false)
  const claims = report.claims.filter(c => c.sourceId === source.id)
  const groups = report.questions.filter(q => !question || question.id === q.id)
  const matches = groups.flatMap(q => claims.filter(c => q.rows.some(r => r.claimIds.includes(c.id))).map(c => ({ c, label: q.label })))
  const extra = question ? [] : claims.filter(c => !matches.some(m => m.c.id === c.id)).map(c => ({ c, label: c.display }))
  return <dialog ref={dialog} aria-labelledby="page-title" onCancel={close} onClick={e => { if (e.target === dialog.current) close() }}>
    <div class="evidence">
      <button class="icon close" aria-label="Close source" onClick={close}><Icon name="close"/></button>
      <Boat kind={source.kind} visitor={source.owner === 'third-party'}/>
      <h2 id="page-title">{source.title}</h2>
      <p class="muted">{statusText[source.status]}{source.readAt && ' · ' + time(source.readAt)}</p>
      {source.reason && <p>{source.reason}</p>}
      {practice(source) ? <button class="link" onClick={() => edit(true)}>Open page</button> :
        href && <a class="inline" target="_blank" rel="noopener noreferrer" href={href}>Open page <Icon name="external" size={16}/></a>}
      {editing && <PracticePage source={source} back={() => edit(false)}/>}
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

function shortName(s: Source) {
  if (s.url.includes('hack.produck.dev/quack')) return 'Event page'
  if (s.kind === 'slides' && /48-HOUR BUILD/i.test(s.title)) return 'Kickoff slides'
  return s.title
}
function sourceName(s: Source) {
  return shortName(s) + (s.status === 'cached' ? ' (older copy)' : '')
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
    {report.sources.filter(s => !gone.includes(s.id)).map(s => <button key={s.id} class={'bird ' + s.status} title={sourceName(s)}
      aria-label={working ? s.title + ', ' + statusText[s.status] : undefined} disabled={s.status === 'unused'} onClick={() => inspect(s)}>
      <span class="float"><Boat kind={s.kind} visitor={s.owner === 'third-party'}/></span><span>{working ? shortName(s).replace(/^Discord announcement$/, 'Discord') : s.title}{s.reason && !working && <small>{s.reason}</small>}</span>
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
    {list.map(s => <button key={s.id} title={sourceName(s)} aria-label={'Read ' + sourceName(s) + ' on ' + q.label}
      onClick={() => inspect(s, q)}>
      <Boat kind={s.kind} visitor={s.owner === 'third-party'}/>{!small && <span>{sourceName(s)}</span>}
    </button>)}
  </div>
}

const topic = (q: Question) => q.topic || q.label
const chosen = (q: Question) => q.confidence === 'unsettled' || q.pick == null ? undefined : q.rows[q.pick]
const brief = (s: string) => s.replace(/:00 (?=[ap]m)/gi, ' ')
function Mark({q}: {q:Question}) {
  const state = chosen(q) ? q.confidence : 'unsettled'
  return <span class={'mark ' + state}>{state === 'unsettled' ? <b>?</b> : <Icon name={state === 'likely' ? 'crown' : 'check'} size={17}/>}{state}</span>
}

function Flock({list, other = [], arrival}: {list:Source[]; other?:Source[]; arrival?:string}) {
  const returning = list.find(s => s.id === arrival)
  return <span class="flock" aria-hidden="true">
    {list.filter(s => s.id !== arrival).map(s => <Boat key={s.id} kind={s.kind} visitor={s.owner === 'third-party'}/>)}
    {returning && <span class="arrival"><Boat kind={returning.kind} visitor={returning.owner === 'third-party'}/></span>}
    {other.length > 0 && <span class="drifted">{other.map(s => <Boat key={s.id} kind={s.kind} visitor={s.owner === 'third-party'}/>)}</span>}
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
        const all = q.rows.map(r => brief(r.display)).join(' or ')
        const text = pick ? brief(pick.display) : all
        const answer = text.length <= 32 ? text : q.rows.length + ' different answers'
        return <a key={q.id} class="summaryLine" title={q.label + ' · ' + text} href={'#question-' + encodeURIComponent(q.id)}>
          <span class="topic">{topic(q)}</span><strong class={answer.length > 20 ? 'compact' : ''}>{answer}</strong><Mark q={q}/>
          <Flock list={list} other={other}/><Icon name="down" size={20}/>
        </a>
      })}
      {outside.size > 0 && <div class="outliers"><b>{outside.size === 1 ? 'Check this page' : 'Pages to check'}</b> {Array.from(outside).map(s => <span key={s.id}><Boat kind={s.kind} visitor={s.owner === 'third-party'}/>{sourceName(s)}</span>)}</div>}
    </> : !changed.length && <>
      <h2>{solo ? 'One boat so far' : unclear ? 'Some answers are unclear' : matched ? 'All in a row' : 'No matching answers yet'}</h2>
      <Flock list={pages}/>
      <p>{solo ? 'Paste the announcement too so we can compare the two.' : unclear ? 'Check which rules apply to you below.' : matched ? 'The pages agree on the answers below.' : 'Try another link or add the announcement.'}</p>
    </>}
  </section>
}

const answerFor = (report: Report, q: Question) => reply(report, q, location.origin + '/r/' + report.id, sourceName)

function Pond({ report, inspect, q }: View & { q: Question }) {
  const pick = chosen(q)
  const reason = (s: string) => report.sources.reduce((line, page) => page.title ? line.replaceAll(page.title, sourceName(page)) : line, s)
    .replace(/^Kickoff slides was /, 'The kickoff slides were ').replace(/^Event page is /, 'The event page is ')
  return <article class="pond" id={'question-' + q.id} tabIndex={-1}>
    <div class="questionTitle"><h3>{q.label}</h3><Mark q={q}/></div>
    <div class="comparison">
      <div class="lanes">
        {q.rows.map((row, i) => <div class={'lane' + (row.display.length > 35 ? ' long' : '') + (pick === row ? ' picked' : '')} key={i}>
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
        {q.state === 'disagree' && <details class="ask"><summary>Answer the chat <Icon name="down" size={17}/></summary>
          <p>{answerFor(report, q)}</p><Copy label="Copy answer" value={answerFor(report, q)}/>
        </details>}
        {q.ask && <details class="ask"><summary>Ask the organiser <Icon name="down" size={17}/></summary>
          <p>{q.ask}</p><Copy label="Copy message" value={q.ask}/>
        </details>}
      </div>
    </div>
  </article>
}

function wordings(q: Question) {
  return q.rows.length > 2 ? q.rows[0].display + ' · ' + q.rows.length + ' wordings' : q.rows.map(r => r.display).join(' or ')
}

function Answer({report, inspect, q}: View & {q:Question}) {
  const [open, toggle] = useState(false)
  return <div class="answer">
    <div class="answerMain">
      <button aria-expanded={open} onClick={() => toggle(!open)}><span>{q.label}</span><b>{wordings(q)}</b><Icon name="down" size={18}/></button>
      <Queue small {...{report, inspect, q}} rows={q.rows}/>
    </div>
    {open && <div class="wordings">
      {q.rows.map((r,i) => <section key={i}>
        <b>{r.display}</b>
        {members(report,[r]).map(s => <div key={s.id}>
          <button class="link" onClick={() => inspect(s,q)}>{sourceName(s)}</button>
          {report.claims.filter(c => c.sourceId === s.id && r.claimIds.includes(c.id)).map(c => <blockquote key={c.id}>{c.quote}</blockquote>)}
        </div>)}
      </section>)}
      {q.reasons.map((reason,i) => <p key={i}>{reason}</p>)}
    </div>}
  </div>
}

export function LiveRows({report, inspect}:View) {
  const latest = report.questions
  const known = new Set(latest.flatMap(q => q.rows.flatMap(r => r.claimIds)))
  const pending = report.claims.filter(c => !known.has(c.id)).slice(-3)
  return <section class="forming">
    <h2 aria-live="polite">{latest.length ? latest.length + (latest.length === 1 ? ' question' : ' questions') + ' so far' : 'Answers so far'}</h2>
    {pending.map(c => <div class="partial" key={c.id}><Boat kind={report.sources.find(s => s.id === c.sourceId)?.kind}/>{c.display}</div>)}
    {latest.map(q => <div class="liveRow" key={q.id}><h3>{q.label}</h3>
      {q.rows.map((r,i) => <div key={i}>{r.display}<Queue small {...{report,inspect,q}} rows={[r]}/></div>)}
    </div>)}
  </section>
}

function practice(s:Source) {
  const url = safeUrl(s.url)
  return url && new URL(url).origin === location.origin && /^\/practice\/[\w-]{6,20}\/(event|listing|slides)$/.test(new URL(url).pathname)
}

function PracticePage({source, edits, back}: {source:Source; edits?:Fix[]; back:(changed:boolean)=>void}) {
  const dialog = useModal()
  const changed = useRef(false)
  const close = () => back(changed.current)
  return <dialog class="practicePage" ref={dialog} aria-label={sourceName(source)} onCancel={close}>
    <div class="practice">
      <span>{edits?.length ? <>Choose <b>{edits.map(f => f.to).join(' · ')}</b> on this page.</> : sourceName(source)}</span>
      <button class="primary" onClick={close}>Back to report</button>
    </div>
    <iframe title={sourceName(source)} src={new URL(source.url).pathname + (mock ? '?mock=1' : '')}
      onLoad={e => {
        const doc = e.currentTarget.contentDocument
        doc?.addEventListener('change', () => { changed.current = true })
        doc?.addEventListener('keydown', event => {
          if (event.key === 'Escape') { event.preventDefault(); close() }
          if (event.key !== 'Tab') return
          const items = doc.querySelectorAll('a[href],button:enabled,select:enabled')
          if (doc.activeElement === items[event.shiftKey ? 0 : items.length-1]) {
            event.preventDefault()
            dialog.current?.querySelector('button')?.focus()
          }
        })
      }}/>
  </dialog>
}

export function Findings({ report, inspect, joined, unused, review }: View & { joined: Record<string,string>; unused: Source[]; review:()=>void }) {
  const group = (state: Question['state']) => report.questions.filter(q => q.state === state)
  const issues = group('disagree')
  const agreed = group('agree')
  const single = group('single')
  return <>
    <Summary {...{report,issues,joined}}/>
    {Array.from(new Set(report.notes)).map(note => <p class="reportNote" key={note}>{note}</p>)}
    {report.sources.some(practice) && <div class="practice">
      {issues.length ? <>See what to edit.<button class="primary" onClick={review}>I run this page <Icon name="arrow" size={18}/></button></> :
        <>Ready to try another check?<a class="primary" href={mock ? '/?mock=1' : '/'}>New check</a></>}
    </div>}
    {(issues.length > 0 || group('unclear').length > 0) && <div class="sectionTitle"><h2>Where pages differ</h2><span>Pick a boat to see the exact words.</span></div>}
    {report.questions.filter(q => q.state === 'disagree' || q.state === 'unclear').map(q => <Pond key={q.id} {...{ report, inspect, q }}/>)}
    {agreed.length > 0 && <section class="agreements">
      <div class="sectionTitle"><h2>All in a row <span>({agreed.length})</span></h2><span>Open a question to compare the wording.</span></div>
      {agreed.map(q => <Answer key={q.id} {...{report, inspect, q}}/>)}
    </section>}
    {single.length > 0 && <details class="fold"><summary>Found on one page ({single.length}) <Icon name="down"/></summary>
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
  const issues = report.questions.filter(q => q.state === 'disagree')
  const isPractice = report.sources.some(practice)
  const [choices, choose] = useState<Choices>(() => {
    const choices: Choices = {}
    for (const q of issues) {
      if (chosen(q)) choices[q.id] = q.pick!
      else if (isPractice) {
        const event = q.rows.findIndex(row => members(report,[row]).some(s => practice(s) && s.url.endsWith('/event')))
        if (event >= 0) choices[q.id] = event
      }
    }
    return choices
  })
  const [list, setList] = useState<Fix[]>([])
  const [pageId, openPage] = useState<string>()
  const [editing, edit] = useState(false)
  const [visited, visit] = useState<string[]>([])
  const action = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  useEffect(() => {
    if (!editing && returning.current) {
      returning.current = false
      action.current?.focus()
    }
  }, [editing])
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
  return <section class={'owner' + (isPractice ? ' rehearsal' : '')}>
    <div class="choices"><h2>Pick the right answers</h2>
      <p>{isPractice ? 'Use the suggested answers or choose your own.' : 'Start with the suggested answers. Choose any that are still open.'}</p>
      {issues.map(q => <label key={q.id}>{topic(q)}
        <select value={choices[q.id] ?? ''} onChange={e => {
          const next = {...choices}
          if (e.currentTarget.value === '') delete next[q.id]
          else next[q.id] = Number(e.currentTarget.value)
          visit([]); setList([]); setError(''); setBusy(false); choose(next)
        }}>
          <option value="">Leave open</option>
          {q.rows.map((r,i) => <option value={i} key={i}>{r.display}</option>)}
        </select>
      </label>)}
    </div>
    <div class="edits">
      <h2>Edits by page</h2>
      <p>{isPractice ? 'Replace the crossed-out words with the new wording.' : 'Find the words on the left. Copy the replacement on the right.'}</p>
      {busy && <p role="status">Preparing edits…</p>}
      {!error && !busy && !list.length && <p>No edits for these choices.</p>}
      {error && <p role="alert">{error} <button class="link" onClick={() => choose({...choices})}>Try again</button></p>}
      <div class="pagePicker">{pages.map(s => <button key={s.id} aria-pressed={s === selected} onClick={() => openPage(s.id)}>
        <Boat kind={s.kind} visitor={s.owner === 'third-party'}/>{sourceName(s)} ({list.filter(f => f.sourceId === s.id).length})
      </button>)}</div>
      {pages.filter(s => s === selected).map(s => {
        const changes = list.filter(f => f.sourceId === s.id)
        const url = safeUrl(s.url)
        return changes.length > 0 && <section key={s.id} class="pageEdits">
          <div><h3>{url && !practice(s) ? <a class="inline" href={url} target="_blank" rel="noopener noreferrer">{sourceName(s)} <Icon name="external" size={17}/></a> : sourceName(s)}</h3>
            {s.url && !practice(s) && <button class="link" onClick={() => run({ id:report.id,sourceId:s.id })}><Icon name="retry" size={17}/>Check this page again</button>}</div>
          {new Set(changes.map(f => f.from)).size < changes.length && <p class="overlap">Some edits share a line. Combine those changes before you paste.</p>}
          {changes.map(f => <div key={f.claimId} class="edit">
            <del>{f.from}</del><Icon name="arrow" size={17}/>{f.to ? <><ins>{f.to}</ins><Copy value={f.to}/></> : <span>We could not verify a replacement.</span>}
          </div>)}
          {practice(s) && <div class="practice">
            {visited.includes(s.id) ? <>Check your changes.<button ref={action} class="primary" onClick={() => run({id:report.id})}>Check again <Icon name="retry" size={17}/></button>
              <button class="link" onClick={() => edit(true)}>Reopen page</button></> :
              <>Choose the new wording.<button ref={action} class="primary" onClick={() => edit(true)}>Open page <Icon name="arrow" size={18}/></button></>}
          </div>}
          {editing && <PracticePage source={s} edits={changes} back={changed => {
            returning.current = true
            edit(false)
            if (!changed) return
            const seen = [...visited,s.id]
            visit(seen)
            const next = pages.find(page => !seen.includes(page.id))
            if (next) openPage(next.id)
          }}/>}
        </section>
      })}
    </div>
  </section>
}

export function Watch({ report, save }: { report: Report; save: (r: Report) => void }) {
  const [pending, setPending] = useState<Frequency>()
  const [message, setMessage] = useState('')
  const calendar = endpoint('calendar', report.id)
  const feed = endpoint('feed', report.id)
  async function change(every: Frequency) {
    setPending(every)
    setMessage('')
    try { save(await watch(report, every)); setMessage(mock ? 'Sample preference saved for this session.' : 'Schedule saved.') }
    catch (e) { setMessage((e as Error).message + ' Try selecting the schedule again.') }
    finally { setPending(undefined) }
  }
  return <>
    <section class="sheet">
      <h2>Keep watch</h2>
      <p>{mock ? 'This sample shows how a schedule works. It won’t run live checks.' : 'Check for changes automatically and keep your calendar up to date.'}</p>
      <fieldset disabled={!!pending}><legend>Check these sources</legend>
        <div class="options">{(['hour','day','off'] as const).map((v,i) => <label key={v}>
          <input type="radio" name="frequency" checked={(pending ?? report.watch?.every ?? 'off') === v} onChange={() => change(v)}/>{['About every hour','Daily','Off'][i]}</label>)}</div>
      </fieldset>
      <div role="status">{pending ? 'Saving…' : message}</div>
      {report.watch?.nextAt && <p>Next check due from {time(report.watch.nextAt)}</p>}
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
        <div><h3>{item.label}</h3><small>{report.sources.filter(s => s.id === item.sourceId).map(sourceName)} · {time(item.at)}</small></div>
        <div><del>{item.from}</del> to <ins>{item.to}</ins></div></div>)}
    </section>
  </>
}

export function KeyField() {
  const [key, set] = useState(sessionKey())
  return <div class="keyField"><label>Use your own Produck key
    <input type="password" autoComplete="off" spellcheck={false} value={key} placeholder="Paste your key" onInput={e => set(sessionKey(e.currentTarget.value.trim()))}/>
  </label><small>Saved in this tab and sent with your check.</small></div>
}

function service(route: string) {
  const name = route.split(':')[0]
  return name === 'direct' ? 'Direct read' : name.charAt(0).toUpperCase() + name.slice(1)
}

function issue(call: Call) {
  if (call.status === 429) return 'Too many requests'
  if (call.status === 402) return 'Out of credits'
  if (call.status === 401) return 'Needs a login'
  return call.note?.split(/, trying once more|\. (?:Skipped|Switched|Tried)/)[0] || 'Service unavailable'
}

function activity(call: Call) {
  if (call.outcome !== 'ok') return issue(call) + ' · ' + ({
    retried: 'trying again', switched: 'switching services', skipped: 'skipped', failed: 'failed'
  })[call.outcome]
  if (call.route === 'produck:search') return 'looked for a service'
  if (/^(search the web|find other public pages)/i.test(call.why)) return 'searched the web'
  if (call.route === 'direct') return '· ' + call.why.replace(/^Read /, '').replace(/^Open /, '')
  return call.why.replace(/^Read /, 'read ').replace(/^Open /, 'opened ')
}

export function LiveCalls({calls}: {calls:Call[]}) {
  return <div class="activity">
    <b>Service calls{calls.some(c => c.route.includes(':')) && ' through Produck'}</b>
    <div aria-live="polite">{calls.slice(-3).reverse().map(c => <div key={c.id}>
      <span><strong>{service(c.route)}</strong> {activity(c)}</span> · {(c.ms/1000).toFixed(1)} s
    </div>)}</div>
  </div>
}

function outcome(calls: Call[], call: Call) {
  if (call.outcome === 'ok') return 'Worked'
  const next = calls.slice(calls.indexOf(call)+1).find(c => c.why === call.why && c.outcome !== 'skipped')
  const move = next ? (service(next.route) === service(call.route) ? 'Tried again' :
    next.route === 'direct' ? 'Tried reading the page directly' : 'Tried ' + service(next.route))
    + (next.outcome === 'ok' ? ' and it worked' : '') : call.outcome === 'skipped' ? 'Skipped this call' : 'No result from this call'
  return issue(call).replace(/\.$/,'') + '. ' + move + '.'
}

export function Log({ report, run }: Action) {
  const groups = new Map<string, Call[]>()
  for (const call of report.calls) {
    const name = service(call.route)
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(call)
  }
  const providers = Array.from(new Set(['firecrawl','tavily','exa', ...report.calls.filter(c => c.route.includes(':') && !c.route.startsWith('produck:')).map(c => c.route.split(':')[0])]))
  return <section class="log">
    <div class="logHead">
      <div><h2>What we asked Produck for</h2>
        <div class="totals"><b>{(report.stats.ms/1000).toFixed(1)} s</b><b>{report.calls.length} service calls</b><b>{report.stats.modelCalls} model calls</b><b>${report.stats.usd.toFixed(4)}</b></div>
      </div><KeyField/>
    </div>
    <div class="unplug">
      <div class="tug" aria-hidden="true"><Boat/><svg viewBox="0 0 80 50" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round">
        <path d="M82 14Q62 47 42 29M21 21L8 17M19 31L6 27"/><path d="M24 12L42 18Q54 42 33 44L15 39Z" fill="#ffcd49"/>
      </svg></div>
      <div><h3>Pull the plug</h3><p>Run the same check with one service switched off.</p></div>
      <div class="actions">{providers.map(name => <button class="secondary" key={name} onClick={() => run({ from: report.id, unplug: [name] })}>Unplug {service(name)}</button>)}</div>
    </div>
    {!report.calls.length && <p>No calls recorded.</p>}
    {Array.from(groups, ([name, calls]) => <section class="service" key={name}>
      <h3>{name}</h3>
      {calls.map(call => <div class="call" key={call.id}>
        <div title={call.route}>{call.why}{call.outcome === 'ok' && call.note && <small>{call.note}</small>}</div>
        <strong class={call.outcome === 'ok' ? 'success' : 'warning'}>{outcome(report.calls,call)}</strong>
        <span title={time(call.at)}>{call.status || 'No reply'} · {call.ms} ms</span>
      </div>)}
    </section>)}
  </section>
}
