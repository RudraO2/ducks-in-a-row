import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/dm-sans'
import './style.css'
import { Boat, Icon, Mark, Parade, Scenery } from './art'
import { getReport, mock, replay, safeUrl, ServiceError, stream, update } from './api'
import type { Announcement, Check, Input, Question, Report } from './api'
import { Copy, Evidence, Findings, KeyField, LiveCalls, LiveRows, Log, Organiser, Sources, time, Watch, members } from './report'
import { examples } from './examples'
import type { Inspect } from './report'

const homePath = '/check' + (mock ? '?mock=1' : '')
const reportPath = (id: string) => '/r/' + encodeURIComponent(id) + (mock ? '?mock=1' : '')
const tabs = ['Report', 'I run this page', 'Keep watch', 'Check log']
function practiceUrl() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(10)), n => (n % 36).toString(36)).join('')
  return location.origin + '/practice/' + id + '/event'
}
function Home({ run }: { run: (input: Input) => void }) {
  const [url, setUrl] = useState('')
  const [notes, setNotes] = useState<Announcement[]>([])
  const add = useRef<HTMLButtonElement>(null)
  const newest = useRef<HTMLTextAreaElement>(null)
  const previousCount = useRef(0)
  useEffect(() => {
    if (notes.length > previousCount.current) newest.current?.focus()
    previousCount.current = notes.length
  }, [notes.length])
  const [error, setError] = useState('')
  function submit(e: Event) {
    e.preventDefault()
    const input = url.trim()
    const link = input ? safeUrl(/^[^:/\s]+\.[^:/\s]+/.test(input) ? 'https://' + input : input) : undefined
    if (input && !link) return setError('Use a web link starting with https:// or http://.')
    if (!input && !notes.length) return setError('Enter a link or paste an announcement.')
    if (notes.some(n => !n.text.trim())) return setError('Add a message or remove the empty announcement.')
    setError('')
    run({ ...link && { url: link }, ...notes.length && { pasted: notes.map((n,i) => ({...n, label: n.label.trim() || 'Announcement ' + (i+1)})) } })
  }
  return <main><section class={'home' + (notes.length ? ' expanded' : '')}>
    <Scenery/>
    {mock && <div class="sampleNote">Sample mode · <a href="/">Switch to live checks</a></div>}
    <div class="hero">
      <Parade/>
      <h1>Ducks in a Row</h1>
      <p class="intro">See where pages disagree and which answer to go with.</p>
      <form onSubmit={submit}>
        <div class="search">
          <Icon name="link" size={27}/>
          <input type="text" inputMode="url" autoCapitalize="off" spellcheck={false} placeholder="Paste a link here" aria-label="Link to check" value={url} onInput={e => setUrl(e.currentTarget.value)}/>
          <button class="primary" type="submit">Check{notes.length ? '' : ' link'} <Icon name="arrow" size={23}/></button>
        </div>
        {error && <p role="alert">{error}</p>}
        {notes.map((note, i) => <fieldset class="note" key={i}>
          <legend>Announcement {i+1}</legend>
          <button type="button" class="icon close" aria-label={'Remove announcement ' + (i+1)} onClick={() => {
            setNotes(notes.filter((_, index) => index !== i)); add.current?.focus()
          }}><Icon name="close"/></button>
          <label>Message<textarea ref={i === notes.length-1 ? newest : undefined} required rows={3} aria-describedby={'privacy-'+i} placeholder="Paste the full text" value={note.text} onInput={e => { note.text = e.currentTarget.value; setNotes([...notes]) }}/></label>
          <small id={'privacy-'+i}>Quotes from it can appear in the report. Anyone with the link can read those.</small>
          <div class="noteFields">
            <label>Where did you get it? <small>(optional)</small><input placeholder="Discord" value={note.label} onInput={e => { note.label = e.currentTarget.value; setNotes([...notes]) }}/></label>
            <fieldset><legend>Who wrote it?</legend><div class="options">
              {(['organiser','someone'] as const).map(from => <label key={from}><input type="radio" name={'author-'+i} checked={note.from === from}
                onChange={() => { note.from = from; setNotes([...notes]) }}/>{from === 'organiser' ? 'The organiser' : 'Someone else'}</label>)}
            </div></fieldset>
          </div>
        </fieldset>)}
        <button ref={add} type="button" class="add link" onClick={() => setNotes([...notes,{ label: '', text: '', from: 'organiser' }])}><Icon name="plus" size={18}/>{notes.length ? 'Add another announcement' : 'Paste an announcement'}</button>
        <p class="tip">Best with both a link and the message you got on Discord or WhatsApp.</p>
        {notes.length > 0 && <button class="primary bottom" type="submit">Check sources <Icon name="arrow"/></button>}
      </form>
      {!notes.length && <div class="examples">
        {examples.map(({id,title,line}) => <a class="inline" key={id} title={title} href={reportPath(id)}><b>{title}</b><span>{line}</span><Icon name="arrow" size={18}/></a>)}
        <button class="link" onClick={() => run({url: practiceUrl()})}>Try the whole loop on a practice pond <Icon name="arrow" size={18}/></button>
      </div>}
    </div>
  </section>
  <section class="explainer">
    <div class="ripples"/>
    <h2>One boat for each page</h2>
    <p>Pages with the same answer sail together.</p>
    <div class="demo" role="img" aria-label="Three pages say 8 pm. One says 9 pm.">
      <div><b>8 pm</b><Boat/><Boat kind="slides"/><Boat kind="listing"/></div>
      <div><b>9 pm</b><Boat kind="pasted"/></div>
    </div>
    <p><b>Run a page?</b> Get the exact words to fix.</p>
    <div class="mcp"><b>Other agents can ask too</b><code>{location.origin}/api/mcp</code><Copy value={location.origin + '/api/mcp'}/></div>
  </section></main>
}

function Working({ report, inspect, line }: { report?: Report; inspect: Inspect; line: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now()-start)/1000)),1000)
    return () => clearInterval(timer)
  }, [])
  return <main class={'wrap working' + (report?.questions.length ? ' comparing' : '')}>
    <h1>{report?.subject.title || 'Checking the link'}</h1>
    <div class="line" role="status">{line}</div>
    <div class="timer"><Icon name="clock" size={17}/>{seconds}s elapsed {report && ' · ' + report.sources.filter(s => ['read','cached'].includes(s.status)).length + ' read'}</div>
    {report && <LiveCalls calls={report.calls}/>}
    <div class="pool">
      <Scenery/>
      {report?.sources.length ? <Sources working report={report} inspect={inspect}/> : <Parade/>}
      <div class="ripples"/>
    </div>
    {report && (report.questions.length || report.claims.length) ? <LiveRows report={report} inspect={inspect}/> :
      <p>{report?.sources.length ? 'Pick a boat to see what we’ve read so far.' : 'Looking for public pages. This can take a minute.'}</p>}
    {seconds >= 65 && <p>This is taking longer than usual. You can start a new check at any time.</p>}
  </main>
}

function App() {
  const [screen, show] = useState<'home' | 'loading' | 'running' | 'done' | 'error'>('home')
  const [raw, setReport] = useState<Report>()
  // Separate excluded pages before they can reach any chart, inspector or edit control.
  const report = useMemo(() => raw && ({
    ...raw, sources: raw.sources.filter(s => s.status !== 'unused')
  }), [raw])
  const unused = raw?.sources.filter(s => s.status === 'unused') ?? []
  const [tab, switchTab] = useState(0)
  const [selected, select] = useState<{ sourceId: string; question?: Question }>()
  const [line, say] = useState('')
  const [failure, fail] = useState('')
  const [limited, setLimited] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [joined, setJoined] = useState<Record<string,string>>({})
  const current = useRef<AbortController>()
  const loadedPath = useRef(location.pathname + location.search)
  const retry = useRef<() => void>()
  const inspect: Inspect = (source, question) => select({ sourceId: source.id, question })
  function reset() {
    current.current?.abort()
    current.current = new AbortController()
    setReport(undefined)
    switchTab(0)
    setJoined({})
    select(undefined)
    window.scrollTo(0,0)
    return current.current.signal
  }
  function display(value: Report) {
    const path = reportPath(value.id)
    if (location.pathname + location.search !== path) history.replaceState(null, '', path)
    loadedPath.current = path
    setReport(value)
  }
  function finish(value: Report, previous?: Report) {
    if (value.status === 'failed') throw new Error(value.error || 'This check could not finish.')
    if (value.status === 'running') throw new Error('This check is still running. Try again in a moment.')
    display(value)
    select(undefined)
    const arrivals: Record<string,string> = {}
    for (const q of value.questions.filter(q => q.state === 'agree')) {
      const old = previous?.questions.find(o => o.label === q.label) ?? previous?.questions.find(o => o.id === q.id)
      if (old?.state === 'disagree' && previous) {
        const now = members(value, q.rows)
        const moved = members(previous, old.rows.filter(row => !q.rows.some(r => r.display === row.display)))
        const boat = now.find(s => value.changes.slice(previous.changes.length).some(c => c.questionId === q.id && c.sourceId === s.id))
          ?? now.find(s => moved.some(m => m.id === s.id || (m.url && m.url === s.url))) ?? now.at(-1)
        if (boat) arrivals[q.id] = boat.id
      } else if (mock && !previous && value.id === 'joined') {
        const item = value.changes.find(c => c.questionId === q.id)
        if (item) arrivals[q.id] = item.sourceId
      }
    }
    setJoined(arrivals)
    show('done')
    window.scrollTo(0,0)
  }
  function problem(e: unknown) {
    setLimited(e instanceof ServiceError && e.status === 429)
    fail(e instanceof ServiceError && e.status === 404 ? 'There’s no report at this address. Check the link or start a new check.' :
      e instanceof TypeError ? 'Couldn’t reach the check service. Check your connection and try again.' :
      e instanceof SyntaxError ? 'The check service sent an unreadable response. Try again.' : (e as Error).message)
    show('error')
    select(undefined)
  }
  async function load() {
    loadedPath.current = location.pathname + location.search
    const signal = reset()
    const match = location.pathname.match(/^\/r\/([^/]+)\/?$/)
    if (!match) {
      if (replay && new URLSearchParams(location.search).has('replay')) return run({})
      show('home'); return
    }
    retry.current = load
    show('loading')
    try {
      const value = await getReport(decodeURIComponent(match[1]),signal)
      if (!signal.aborted) finish(value)
    } catch (e) { if (!signal.aborted) problem(e) }
  }
  async function run(body: Check, previous = report) {
    const signal = reset()
    retry.current = () => run(body, previous)
    say('Getting the check ready…')
    show('running')
    let value: Report | undefined
    try {
      for await (const event of stream(body,signal)) {
        if (signal.aborted) return
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'say') say(event.text)
        if (event.type === 'start') value = event.report
        if (event.type === 'done') {
          finish(event.report, 'id' in body ? previous : undefined)
          return
        }
        if (value) { value = update(value,event); setReport(value) }
      }
      if (!signal.aborted) throw new Error('The connection closed before the report was ready. Try again.')
    } catch (e) { if (!signal.aborted) problem(e) }
  }
  useEffect(() => {
    load()
    const network = () => setOnline(navigator.onLine)
    const navigate = () => {
      if (loadedPath.current !== location.pathname + location.search) load()
    }
    window.addEventListener('popstate',navigate)
    window.addEventListener('online',network)
    window.addEventListener('offline',network)
    return () => {
      current.current?.abort()
      window.removeEventListener('popstate',navigate)
      window.removeEventListener('online',network)
      window.removeEventListener('offline',network)
    }
  }, [])
  useEffect(() => {
    document.title = (report?.subject.title ? report.subject.title + ' · ' : '') + 'Ducks in a Row'
  }, [report?.subject.title])
  const source = report?.sources.find(s => s.id === selected?.sourceId)
  const read = report?.sources.filter(s => ['read','cached'].includes(s.status)).length
  const failed = report?.sources.filter(s => s.status === 'failed') || []
  const active = current.current
  return <>
    {!online && <div class="offline" role="status">You’re offline. Reconnect to check live pages.</div>}
    {screen === 'home' ? <Home run={run}/> : <>
      <header><div class="wrap">
        <a class="brand" href={mock ? '/?mock=1' : '/'}><Mark/>Ducks in a Row</a>
        {mock && <span class="sample">Sample</span>}
        <a class="inline new" href={homePath}><Icon name="plus" size={18}/>New check</a>
      </div></header>
      {screen === 'loading' && <main class="wrap working" role="status"><Parade/><h2>Opening report…</h2></main>}
      {screen === 'running' && <Working report={raw} {...{ line, inspect }}/>}
      {screen === 'error' && <main class="wrap working">
        <Boat kind="slides"/><h1>Couldn’t finish the check</h1><p role="alert">{failure}</p>
        {limited && <KeyField/>}
        <div class="actions"><button class="primary" onClick={() => retry.current?.()}>Try again <Icon name="retry"/></button>
        <a href={homePath}>Check a different link</a></div>
      </main>}
      {screen === 'done' && report && <main class="wrap report">
        <div class="headline"><div><h1>{report.subject.title}</h1>
          <div class="meta">{read} {read === 1 ? 'source' : 'sources'} compared{report.checkedAt && <time title={time(report.checkedAt)}> · {new Date(report.checkedAt).toLocaleString('en-GB', {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</time>}</div></div>
          <div class="actions"><Copy label="Copy report link" value={location.origin + reportPath(report.id)}/>
          {report.sources.some(s => s.url && s.status !== 'unused') && <button class="primary" onClick={() => run({id:report.id})}><Icon name="retry" size={18}/>Check again</button>}</div></div>
        {failed.length > 0 && <div class="failedList">Couldn’t read {failed.map((s,i) => <span key={s.id}>{i > 0 && ', '}<button class="link" onClick={() => inspect(s)}>{s.title}</button></span>)}</div>}
        <nav aria-label="Report views">{tabs.map((title,i) => <button key={title} aria-current={i === tab ? 'page' : undefined} onClick={() => switchTab(i)}>{title}</button>)}</nav>
        {tab === 0 && <Findings {...{ report, inspect, joined, unused }} review={() => {
          switchTab(1)
          document.querySelector<HTMLButtonElement>('nav button:nth-child(2)')?.focus()
        }}/>}
        {tab === 1 && <Organiser {...{ report, run }}/>}
        {tab === 2 && <Watch report={report} save={next => { if (active === current.current) display(next) }}/>}
        {tab === 3 && <Log {...{ report, run }}/>}
      </main>}
      {source && report && <Evidence report={report} source={source} question={selected?.question} close={() => select(undefined)}/>}
    </>}
  </>
}
const root = document.getElementById('app')!
if (mock && location.pathname.startsWith('/practice/')) {
  import('./mock/editor').then(({Editor}) => render(<Editor/>, root))
} else render(<App/>,root)
